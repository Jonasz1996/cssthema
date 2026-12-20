"""Plugin "Over & updates" (Beheer > Over & updates): versie, nieuwe releases en zelfupdate.

Drie dingen:

1. **Versie-info**: versie (`cssthema.__version__`), commit en builddatum. Volgorde: de omgeving
   (`BUILD_COMMIT`, `BUILD_DATE`, gezet bij het bouwen van de Docker-image), anders de git-checkout
   van de code (installatie zonder Docker en ClusterForge: `/opt/cssthema` is een checkout), en
   anders "onbekend". Zonder BUILD_DATE is de datum die van de commit.
2. **Releases**: GitHub Releases van `UPDATE_REPO` (of wat een admin in het scherm bewaarde, of de
   `origin` van de checkout, of de huidige repo). De API-basis is instelbaar (`UPDATE_API_URL`)
   voor een toekomstige publieke organisatie of een GitHub Enterprise. Eén vraag per uur per
   node (GitHub staat 60 per uur toe zonder token); de knop "Nu controleren" vraagt opnieuw.
3. **Zelfupdate** (alleen installatie zonder Docker en zonder ClusterForge): de api (gebruiker
   `cssthema`, geen root) schrijft een aanvraag in `UPDATE_DIR/aanvraag.json`. De systemd-unit
   `cssthema-update.path` start dan `cssthema-update.service` (root), die eerst een back-up maakt
   (database, css-files, storage en configuratie), dan de release uitcheckt, install.sh draait,
   de gezondheid controleert en bij een fout alles terugzet. De voortgang staat in
   `UPDATE_STATUS_DIR/status.json` (van root, alleen-lezen voor de api).

Hoe cssthema weet wie hem beheert (`detect_install`, gedocumenteerd in
docs/ops/over-en-updates.md):

- `INSTALL_BEHEER` in de omgeving (`clusterforge`, `debian`, `docker` of `handmatig`) wint;
- anders **ClusterForge** als `/etc/cf-cssthema` of `/usr/local/lib/clusterforge/cssthema-ctl.sh`
  bestaat (het recept cssthema van ClusterForge maakt die altijd);
- anders **Docker** als `/.dockerenv` bestaat;
- anders **Debian** (install.sh) als `/etc/cssthema/cssthema.env` bestaat;
- anders handmatig.

Onder ClusterForge is er nooit een knop: daar werk je bij via cluster cssthema > Wijzigen > Versie.
"""

import asyncio
import json
import os
import re
import subprocess
import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from cssthema import __version__
from cssthema.config import Settings
from cssthema.db.models import Setting
from cssthema.logging import get_logger
from cssthema.schemas.text import Translated

log = get_logger(__name__)

KEY = "over"
# De huidige thuis van de code. Een publieke organisatie later: UPDATE_REPO of het scherm.
FALLBACK_REPO = "jbogaert-labs/cssthema"
DEFAULT_API_URL = "https://api.github.com"
# Standaardlinks voor wie het project wil steunen (Beheer > Over & updates; overschrijfbaar).
DEFAULT_SPONSOR_URL = "https://github.com/sponsors/Jonasz1996"
DEFAULT_COFFEE_URL = "https://buymeacoffee.com/jbogaertlabs"
CACHE_SECONDS = 3600.0
REFRESH_MIN_SECONDS = 30.0
TIMEOUT_S = 5.0
NOTES_MAX = 20_000
# Hangt de update langer dan dit, dan mag een nieuwe aanvraag (de service is dan weg).
STALE_SECONDS = 45 * 60

REPO_RE = re.compile(r"^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$")
TAG_RE = re.compile(r"^v?\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.-]{1,40})?$")
SHA_RE = re.compile(r"^[0-9a-f]{40}$")

REPO_ROOT = Path(__file__).resolve().parents[4]

Mode = Literal["clusterforge", "debian", "docker", "handmatig"]
Source = Literal["omgeving", "dashboard", "git", "standaard"]


# --- Versie-info --------------------------------------------------------------------------


class BuildInfo(BaseModel):
    version: str
    commit: str | None = Field(default=None, description="Volledige commit-SHA, of null.")
    commit_short: str | None = None
    built_at: datetime | None = None
    built_at_source: Literal["build", "commit"] | None = Field(
        default=None,
        description="build: BUILD_DATE van de image; commit: datum van de commit (zonder build).",
    )


def _git(repo: Path, *args: str) -> str | None:
    """Een git-commando op de checkout; None als git of de checkout er niet is."""
    if not (repo / ".git").exists():
        return None
    try:
        # De checkout is van root, de api draait als cssthema: anders "dubious ownership".
        done = subprocess.run(  # noqa: S603
            ["git", "-c", f"safe.directory={repo}", "-C", str(repo), *args],  # noqa: S607
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return done.stdout.strip() if done.returncode == 0 else None


def _head_from_files(repo: Path) -> str | None:
    """HEAD lezen zonder git (bv. een image zonder git maar met .git)."""
    git = repo / ".git"
    try:
        head = (git / "HEAD").read_text(encoding="utf-8").strip()
        if SHA_RE.match(head):
            return head
        if head.startswith("ref: "):
            ref = head[5:]
            ref_file = git / ref
            if ref_file.is_file():
                value = ref_file.read_text(encoding="utf-8").strip()
                return value if SHA_RE.match(value) else None
            for line in (git / "packed-refs").read_text(encoding="utf-8").splitlines():
                parts = line.split(" ")
                if len(parts) == 2 and parts[1] == ref and SHA_RE.match(parts[0]):
                    return parts[0]
    except OSError:
        return None
    return None


def _parse_date(value: str) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


@lru_cache(maxsize=8)
def _build_info(commit_env: str, date_env: str, repo: Path) -> BuildInfo:
    commit = commit_env.strip().lower() or None
    built_at = _parse_date(date_env) if date_env.strip() else None
    source: Literal["build", "commit"] | None = "build" if built_at else None
    if commit is None:
        out = _git(repo, "log", "-1", "--format=%H%n%cI")
        if out:
            lines = out.splitlines()
            commit = lines[0] if lines and SHA_RE.match(lines[0]) else None
            if built_at is None and len(lines) > 1:
                built_at = _parse_date(lines[1])
                source = "commit" if built_at else None
        else:
            commit = _head_from_files(repo)
    return BuildInfo(
        version=__version__,
        commit=commit,
        commit_short=commit[:7] if commit else None,
        built_at=built_at,
        built_at_source=source,
    )


def build_info(settings: Settings, repo: Path = REPO_ROOT) -> BuildInfo:
    return _build_info(settings.build_commit, settings.build_date, repo)


# --- Wie beheert deze installatie ----------------------------------------------------------


class InstallInfo(BaseModel):
    """Wie deze installatie beheert. Teksten maakt het dashboard (vertaald) uit deze velden."""

    mode: Mode
    source: Literal["omgeving", "detectie"] = Field(
        description="omgeving: INSTALL_BEHEER; detectie: afgeleid uit bestanden op de server."
    )
    marker: str | None = Field(default=None, description="Het bestand waaraan het herkend werd.")
    self_update: bool = Field(description="De knop Bijwerken werkt hier.")
    missing: list[str] = Field(
        default_factory=list,
        description="Debian: bestanden van de zelfupdate die nog ontbreken (install.sh opnieuw).",
    )
    app_dir: str = Field(description="Map van de code op de server.")
    update_command: str | None = Field(
        default=None, description="Commando om met de hand bij te werken (Docker, Debian)."
    )


CF_MARKERS = ("etc/cf-cssthema", "usr/local/lib/clusterforge/cssthema-ctl.sh")
DOCKER_MARKER = ".dockerenv"
DEBIAN_MARKER = "etc/cssthema/cssthema.env"
HELPER_FILES = ("usr/local/sbin/cssthema-update", "etc/systemd/system/cssthema-update.path")
COMPOSE = "docker/compose/docker-compose.yml"


def detect_install(settings: Settings, root: Path = Path("/")) -> InstallInfo:
    mode: Mode
    marker: str | None = None
    source: Literal["omgeving", "detectie"]
    if settings.install_beheer:
        mode, source = settings.install_beheer, "omgeving"
    else:
        source = "detectie"
        cf = next((m for m in CF_MARKERS if (root / m).exists()), None)
        if cf:
            mode, marker = "clusterforge", "/" + cf
        elif (root / DOCKER_MARKER).exists():
            mode, marker = "docker", "/" + DOCKER_MARKER
        elif (root / DEBIAN_MARKER).exists():
            mode, marker = "debian", "/" + DEBIAN_MARKER
        else:
            mode = "handmatig"
    app_dir = str(REPO_ROOT)
    missing: list[str] = []
    command: str | None = None
    if mode == "debian":
        missing = [f"/{name}" for name in HELPER_FILES if not (root / name).exists()]
        command = f"bash {app_dir}/deploy/debian/install.sh"
    elif mode == "docker" and settings.compose_dir:
        command = f"cd {settings.compose_dir} && docker compose pull && docker compose up -d"
    elif mode == "docker":
        compose = f"docker compose -f {COMPOSE} --env-file .env"
        command = f"{compose} pull && {compose} up -d"
    return InstallInfo(
        mode=mode,
        source=source,
        marker=marker,
        self_update=mode == "debian" and not missing,
        missing=missing,
        app_dir=app_dir,
        update_command=command,
    )


# --- Instellingen ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Config:
    repo: str
    repo_source: Source
    api_url: str
    api_url_source: Source
    docs_url: str
    docs_url_source: Source
    coffee_url: str
    coffee_url_source: Source
    sponsor_url: str
    sponsor_url_source: Source
    prerelease: bool


def origin_repo(repo: Path = REPO_ROOT) -> str | None:
    """owner/naam uit de origin van de checkout, als die op github.com staat."""
    url = _git(repo, "remote", "get-url", "origin")
    if not url:
        return None
    match = re.search(r"github\.com[:/]([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+?)(?:\.git)?/?$", url)
    return match.group(1) if match and REPO_RE.match(match.group(1)) else None


@lru_cache(maxsize=1)
def _origin_cached() -> str | None:
    return origin_repo()


def origin_repo_cached() -> str | None:
    """origin_repo() van de code zelf, één keer per proces (ook voor security.txt)."""
    return _origin_cached()


def valid_url(value: str) -> bool:
    parts = urlsplit(value)
    return parts.scheme in ("http", "https") and bool(parts.netloc) and " " not in value


async def _row(session: AsyncSession) -> Setting | None:
    stmt = select(Setting).where(Setting.key == KEY).execution_options(populate_existing=True)
    return (await session.execute(stmt)).scalar_one_or_none()


def _pick(env: str, stored: str, fallback: str, fallback_source: Source) -> tuple[str, Source]:
    if env.strip():
        return env.strip(), "omgeving"
    if stored.strip():
        return stored.strip(), "dashboard"
    return fallback, fallback_source


async def load_config(session: AsyncSession, settings: Settings) -> Config:
    row = await _row(session)
    stored: dict[str, Any] = dict(row.value or {}) if row else {}
    origin = _origin_cached()
    repo, repo_source = _pick(
        settings.update_repo,
        str(stored.get("repo") or ""),
        origin or FALLBACK_REPO,
        "git" if origin else "standaard",
    )
    api_url, api_source = _pick(
        settings.update_api_url, str(stored.get("api_url") or ""), DEFAULT_API_URL, "standaard"
    )
    docs_url, docs_source = _pick(
        settings.docs_url,
        str(stored.get("docs_url") or ""),
        f"https://github.com/{repo}/tree/main/docs",
        "standaard",
    )
    coffee_url, coffee_source = _pick(
        settings.coffee_url, str(stored.get("coffee_url") or ""), DEFAULT_COFFEE_URL, "standaard"
    )
    sponsor_url, sponsor_source = _pick(
        settings.sponsor_url,
        str(stored.get("sponsor_url") or ""),
        DEFAULT_SPONSOR_URL,
        "standaard",
    )
    return Config(
        repo=repo,
        repo_source=repo_source,
        api_url=api_url.rstrip("/"),
        api_url_source=api_source,
        docs_url=docs_url,
        docs_url_source=docs_source,
        coffee_url=coffee_url,
        coffee_url_source=coffee_source,
        sponsor_url=sponsor_url,
        sponsor_url_source=sponsor_source,
        prerelease=bool(stored.get("prerelease", False)),
    )


async def save_config(
    session: AsyncSession,
    *,
    repo: str,
    api_url: str,
    docs_url: str,
    coffee_url: str,
    prerelease: bool,
    actor: Any,
    sponsor_url: str = "",
) -> None:
    row = await _row(session)
    value = {
        "repo": repo.strip(),
        "api_url": api_url.strip().rstrip("/"),
        "docs_url": docs_url.strip(),
        "coffee_url": coffee_url.strip(),
        "sponsor_url": sponsor_url.strip(),
        "prerelease": prerelease,
    }
    if row is None:
        session.add(Setting(key=KEY, value=value, updated_by=actor))
    else:
        row.value = value
        row.updated_by = actor
    await session.commit()
    forget()


# --- Releases -------------------------------------------------------------------------------


class Release(BaseModel):
    tag: str
    name: str
    version: str | None = Field(description="Versie uit de tag (zonder v), of null.")
    published_at: datetime | None = None
    url: str
    notes: str = Field(description="Release-notes (Markdown, als tekst getoond).")
    prerelease: bool
    branch: str | None = Field(
        default=None, description="De branch waarop de release gemaakt is (target_commitish)."
    )
    newer: bool = Field(description="Nieuwer dan wat hier draait.")
    installable: bool = Field(description="Een tag die de zelfupdate kan installeren.")


class ReleaseCheck(BaseModel):
    repo: str
    checked_at: datetime | None = None
    current_version: str
    latest: Release | None = None
    latest_commit: str | None = Field(
        default=None,
        description="Exacte commit van de nieuwste release (voor ClusterForge > Versie).",
    )
    update_available: bool
    releases: list[Release]
    error: Literal["niet_gevonden", "limiet", "onbereikbaar", "antwoord"] | None = Field(
        default=None,
        description="niet_gevonden: repo onbekend of privé; limiet: GitHub weigert even; "
        "onbereikbaar: geen verbinding; antwoord: onverwacht antwoord.",
    )
    error_detail: str | None = None


def parse_version(value: str) -> tuple[int, int, int, int, str] | None:
    """`v1.2.3` of `1.2.3-rc.1` → sorteerbare tuple; een prerelease komt vóór de release."""
    match = re.match(r"^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$", value.strip())
    if not match:
        return None
    pre = match.group(4) or ""
    return (int(match.group(1)), int(match.group(2)), int(match.group(3)), 0 if pre else 1, pre)


def _release(item: dict[str, Any], current: tuple[int, int, int, int, str] | None) -> Release:
    tag = str(item.get("tag_name") or "")
    parsed = parse_version(tag)
    published = item.get("published_at")
    return Release(
        tag=tag,
        name=str(item.get("name") or tag),
        version=tag[1:] if tag.startswith("v") and parsed else (tag if parsed else None),
        published_at=_parse_date(str(published)) if published else None,
        url=str(item.get("html_url") or ""),
        notes=str(item.get("body") or "")[:NOTES_MAX],
        prerelease=bool(item.get("prerelease")),
        branch=str(item.get("target_commitish") or "") or None,
        newer=bool(parsed and current and parsed > current),
        installable=bool(TAG_RE.match(tag)),
    )


class _CheckError(Exception):
    def __init__(self, code: Literal["niet_gevonden", "limiet", "antwoord"], detail: str) -> None:
        super().__init__(detail)
        self.code = code


_cache: dict[tuple[str, str, bool], tuple[float, ReleaseCheck]] = {}


def forget() -> None:
    _cache.clear()


async def _tag_commit(http: httpx.AsyncClient, config: Config, tag: str) -> str | None:
    """De exacte commit achter een tag (ClusterForge wil een commit, nooit "latest")."""
    try:
        response = await http.get(
            f"{config.api_url}/repos/{config.repo}/commits/{tag}",
            headers={"Accept": "application/vnd.github.sha"},
        )
    except httpx.HTTPError:
        return None
    value = response.text.strip() if response.status_code == 200 else ""
    return value if SHA_RE.match(value) else None


async def _fetch(http: httpx.AsyncClient, config: Config, version: str) -> ReleaseCheck:
    current = parse_version(version)
    response = await http.get(
        f"{config.api_url}/repos/{config.repo}/releases", params={"per_page": 20}
    )
    if response.status_code == 404:
        raise _CheckError("niet_gevonden", config.repo)
    if response.status_code in (403, 429):
        raise _CheckError("limiet", f"HTTP {response.status_code}")
    if response.status_code >= 400:
        raise _CheckError("antwoord", f"HTTP {response.status_code}")
    items = response.json()
    if not isinstance(items, list):
        raise _CheckError("antwoord", "geen lijst")
    releases = [
        _release(item, current)
        for item in items
        if isinstance(item, dict)
        and not item.get("draft")
        and (config.prerelease or not item.get("prerelease"))
    ]
    releases.sort(key=lambda r: parse_version(r.tag) or (0, 0, 0, 0, ""), reverse=True)
    latest = releases[0] if releases else None
    return ReleaseCheck(
        repo=config.repo,
        checked_at=datetime.now(UTC),
        current_version=version,
        latest=latest,
        latest_commit=await _tag_commit(http, config, latest.tag) if latest else None,
        update_available=bool(latest and latest.newer),
        releases=releases[:10],
    )


async def check_releases(
    config: Config,
    *,
    refresh: bool = False,
    transport: httpx.AsyncBaseTransport | None = None,
    version: str = __version__,
) -> ReleaseCheck:
    """De releases van de repo, nieuwste eerst. Faalt GitHub: een fout in `error`, geen 500."""
    key = (config.api_url, config.repo, config.prerelease)
    cached = _cache.get(key)
    now = time.monotonic()
    if cached:
        age = CACHE_SECONDS - (cached[0] - now)
        if cached[0] > now and (not refresh or age < REFRESH_MIN_SECONDS):
            return cached[1]
    result: ReleaseCheck
    try:
        headers = {"Accept": "application/vnd.github+json", "User-Agent": f"cssthema/{version}"}
        async with httpx.AsyncClient(
            transport=transport, timeout=TIMEOUT_S, follow_redirects=True, headers=headers
        ) as http:
            result = await _fetch(http, config, version)
    except (httpx.HTTPError, ValueError, _CheckError) as exc:
        code = (
            exc.code
            if isinstance(exc, _CheckError)
            else ("onbereikbaar" if isinstance(exc, httpx.HTTPError) else "antwoord")
        )
        log.info("over_release_check_failed", repo=config.repo, error=str(exc))
        result = ReleaseCheck(
            repo=config.repo,
            checked_at=datetime.now(UTC),
            current_version=version,
            update_available=False,
            releases=[],
            error=code,
            error_detail=str(exc)[:300] or type(exc).__name__,
        )
        # Een fout maar 5 minuten onthouden, zodat een herstel snel zichtbaar wordt.
        _cache[key] = (now + 300, result)
        return result
    _cache[key] = (now + CACHE_SECONDS, result)
    return result


# --- Zelfupdate -----------------------------------------------------------------------------

State = Literal[
    "geen", "aangevraagd", "bezig", "gelukt", "mislukt", "teruggedraaid", "terugdraaien_mislukt"
]


class UpdateStatus(BaseModel):
    state: State
    id: str | None = None
    tag: str | None = None
    dry_run: bool = False
    # cssthema-update (root, buiten de api) schrijft stap en melding in het Nederlands; de api
    # geeft ze in de taal van de gebruiker (locales/teksten). Het log blijft zoals het is.
    step: Translated | None = Field(
        default=None, description="De stap die nu loopt of het laatst liep."
    )
    message: Translated | None = None
    by: str | None = None
    requested_at: datetime | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    from_commit: str | None = None
    to_commit: str | None = None
    backup: str | None = Field(default=None, description="Map van de back-up vóór de update.")
    log: list[str] = Field(default_factory=list)


class UpdateBusyError(RuntimeError):
    pass


def _read_json(path: Path) -> dict[str, Any] | None:
    try:
        if path.stat().st_size > 256 * 1024:
            return None
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return value if isinstance(value, dict) else None


def update_status(settings: Settings) -> UpdateStatus:
    request = _read_json(settings.update_dir / "aanvraag.json")
    if request is not None:
        return UpdateStatus(
            state="aangevraagd",
            id=str(request.get("id") or ""),
            tag=str(request.get("tag") or ""),
            dry_run=bool(request.get("dry_run")),
            by=str(request.get("by") or ""),
            requested_at=_parse_date(str(request.get("at") or "")),
        )
    status = _read_json(settings.update_status_dir / "status.json")
    if status is None:
        return UpdateStatus(state="geen")
    try:
        return UpdateStatus.model_validate(status)
    except ValueError:
        return UpdateStatus(state="geen", message="status.json")


def _busy(status: UpdateStatus) -> bool:
    if status.state == "aangevraagd":
        moment = status.requested_at
    elif status.state == "bezig":
        moment = status.started_at
    else:
        return False
    if moment is None:
        return True
    return (datetime.now(UTC) - moment).total_seconds() < STALE_SECONDS


def request_update(settings: Settings, *, tag: str, dry_run: bool, by: str) -> UpdateStatus:
    """De aanvraag voor cssthema-update.service neerleggen (atomair, één tegelijk)."""
    if not TAG_RE.match(tag):
        raise ValueError(f"ongeldige tag: {tag}")
    current = update_status(settings)
    if _busy(current):
        raise UpdateBusyError(current.state)
    request = {
        "id": uuid.uuid4().hex,
        "tag": tag,
        "dry_run": dry_run,
        "by": by,
        "at": datetime.now(UTC).isoformat(),
    }
    target = settings.update_dir / "aanvraag.json"
    tmp = settings.update_dir / f".aanvraag-{request['id']}.tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o640)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        json.dump(request, handle)
    os.replace(tmp, target)
    return update_status(settings)


async def request_update_async(
    settings: Settings, *, tag: str, dry_run: bool, by: str
) -> UpdateStatus:
    return await asyncio.to_thread(request_update, settings, tag=tag, dry_run=dry_run, by=by)
