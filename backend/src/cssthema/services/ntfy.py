"""Plugin ntfy: meldingen naar de centrale ntfy-server (Beheer > Meldingen (ntfy)).

Centraal meldingsplan (Jonas 8/12): ClusterForge meldt ALLE infra (dienst plat, back-ups,
schijf, certificaten, ...); cssthema meldt alleen eigen functionele problemen, naar topic
`cssthema`. Vaste prioriteitentabel voor alle apps:

    5 urgent   dienst plat / dataverlies        (niet van cssthema: dat doet ClusterForge)
    4 high     degraded: een functie van cssthema werkt niet
    3 default  waarschuwing
    2 low      info
    1 min      gelukt / ruis, ook "Opgelost"

Wat cssthema meldt:

- een app-update die een thema breekt (hostcontrole, 4);
- een publicatie die de apps niet bereikt (cache of nginx niet ververst, 4);
- de koppeling met Authentik faalt (Authentik onbereikbaar of token geweigerd, 4);
- een worker-job van cssthema faalt (3) of een onverwachte fout in de api (3).

Elk probleem heeft een vaste probleem-ID (`cssthema-<soort>-<naam>`): die staat in de tekst en
gaat mee als `X-Sequence-ID`, zodat ntfy (vanaf 2.16) de melding op de telefoon vervangt door
de herinnering en door "Opgelost" met dezelfde ID.

Instellingen, per veld: de omgeving wint (NTFY_URL, NTFY_TOKEN, NTFY_TOPIC, zoals ClusterForge
ze zet), anders wat een admin in het dashboard bewaarde, anders de standaard. Het token staat in
de database alleen versleuteld en gaat nooit terug naar de browser, de log of een melding.
Zonder token staat melden uit; ntfy plat of traag (max 5 s) laat nooit een request of job
falen. Staat de plugin uit, dan doet dit niets: geen request naar ntfy, geen schrijfacties.

Ontdubbelen: een probleem wordt één keer gemeld en pas na 24 uur herinnerd, met het aantal
keer dat het intussen opnieuw voorkwam; komt hetzelfde probleem binnen het uur na "opgelost"
terug, dan geen nieuwe melding (klapperen). Meer dan drie tegelijk gaan in één bundel. De toestand
staat in de tabel `settings` (sleutel `ntfy.status`), gedeeld door alle nodes.
"""

import asyncio
import base64
import hashlib
import os
import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from zoneinfo import ZoneInfo

import httpx
import structlog
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from cssthema import locales, plugins
from cssthema.config import Settings
from cssthema.db.models import Setting
from cssthema.services import taal
from cssthema.services.sso_settings import SecretUnreadableError

log = structlog.get_logger(__name__)

PLUGIN = "ntfy"
KEY = "ntfy"
STATE_KEY = "ntfy.status"
DEFAULT_URL = ""  # geen standaard: NTFY_URL (ClusterForge) of Beheer > Meldingen
DEFAULT_TOPIC = "cssthema"
TIMEOUT_S = 5.0
REMIND_AFTER = timedelta(hours=24)
FLAP_WINDOW = timedelta(hours=1)
# Afgehandelde problemen blijven zo lang staan (voor het klapperen), daarna weg.
FORGET_AFTER = timedelta(hours=2)
# Zoveel losse problemen tegelijk; meer gaat in één bundelmelding.
MAX_SINGLE = 3
_AAD = b"cssthema:ntfy:token"
_VERSION = b"\x01"

Priority = Literal["min", "low", "default", "high", "urgent"]
PRIORITIES: dict[str, int] = {"min": 1, "low": 2, "default": 3, "high": 4, "urgent": 5}
# De vaste tabel van het centrale meldingsplan.
DEGRADED: Priority = "high"  # 4
WARNING: Priority = "default"  # 3
INFO: Priority = "low"  # 2
OK: Priority = "min"  # 1: gelukt / opgelost
Source = Literal["omgeving", "dashboard", "standaard", "geen"]

_TOPIC_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_ID_UNSAFE = re.compile(r"[^A-Za-z0-9_-]+")
_tasks: set[asyncio.Task[Any]] = set()
_TZ = ZoneInfo("Europe/Brussels")


@dataclass(frozen=True)
class Config:
    url: str
    url_source: Source
    topic: str
    topic_source: Source
    token: str = field(repr=False)
    token_source: Source
    token_ok: bool
    min_priority: Priority
    click_base: str
    # Taal van de meldingen: de standaardtaal van de installatie (services.taal).
    language: str = "nl"

    @property
    def active(self) -> bool:
        return bool(self.url and self.topic and self.token)


@dataclass(frozen=True)
class Problem:
    title: str
    body: str
    priority: Priority = WARNING
    tags: str = "warning,cssthema"
    path: str = "/"


def valid_topic(topic: str) -> bool:
    return bool(_TOPIC_RE.match(topic))


def problem_id(key: str) -> str:
    """Vaste probleem-ID voor ntfy (`X-Sequence-ID`, [A-Za-z0-9_-], max 64 tekens).

    `thema:grafana.example.be` → `cssthema-thema-grafana-example-be`. Te lang: ingekort met een
    stukje hash, zodat de ID per sleutel hetzelfde blijft.
    """
    ident = "cssthema-" + _ID_UNSAFE.sub("-", key).strip("-").lower()
    if len(ident) <= 64:
        return ident
    digest = hashlib.sha256(key.encode()).hexdigest()[:10]
    return ident[:53].rstrip("-") + "-" + digest


def _cipher(settings: Settings) -> AESGCM:
    material = (
        settings.encryption_key.get_secret_value()
        if settings.encryption_key and settings.encryption_key.get_secret_value()
        else settings.secret_key.get_secret_value()
    )
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=b"cssthema-settings", info=_AAD).derive(
        material.encode()
    )
    return AESGCM(key)


def encrypt(settings: Settings, plain: str) -> bytes:
    """Zoals het OIDC-secret (AES-GCM, sleutel van ENCRYPTION_KEY of SECRET_KEY), eigen AAD."""
    nonce = os.urandom(12)
    return _VERSION + nonce + _cipher(settings).encrypt(nonce, plain.encode(), _AAD)


def decrypt(settings: Settings, blob: bytes) -> str:
    if len(blob) < 1 + 12 + 16 or blob[:1] != _VERSION:
        raise SecretUnreadableError("onbekend formaat")
    try:
        return _cipher(settings).decrypt(blob[1:13], blob[13:], _AAD).decode()
    except (InvalidTag, UnicodeDecodeError) as exc:
        raise SecretUnreadableError("sleutel klopt niet") from exc


async def _row(session: AsyncSession, key: str, *, lock: bool = False) -> Setting | None:
    stmt = select(Setting).where(Setting.key == key).execution_options(populate_existing=True)
    if lock:
        stmt = stmt.with_for_update()
    return (await session.execute(stmt)).scalar_one_or_none()


async def load_config(session: AsyncSession, settings: Settings) -> Config:
    row = await _row(session, KEY)
    stored: dict[str, Any] = dict(row.value or {}) if row else {}
    env_url = settings.ntfy_url.strip().rstrip("/")
    env_topic = settings.ntfy_topic.strip()
    env_token = settings.ntfy_token.get_secret_value().strip()

    url, url_source = (
        (env_url, "omgeving")
        if env_url
        else (
            (str(stored["url"]).rstrip("/"), "dashboard")
            if stored.get("url")
            else (DEFAULT_URL, "standaard")
        )
    )
    topic, topic_source = (
        (env_topic, "omgeving")
        if env_topic
        else (
            (str(stored["topic"]), "dashboard")
            if stored.get("topic")
            else (DEFAULT_TOPIC, "standaard")
        )
    )
    token, token_source, token_ok = env_token, "omgeving", True
    if not env_token:
        token, token_source, token_ok = "", "geen", True
        blob = row.encrypted_value if row else None
        if blob:
            token_source = "dashboard"  # noqa: S105
            try:
                token = decrypt(settings, blob)
            except SecretUnreadableError:
                token, token_ok = "", False
    priority = str(stored.get("min_priority") or "default")
    return Config(
        url=url,
        url_source=url_source,  # type: ignore[arg-type]
        topic=topic,
        topic_source=topic_source,  # type: ignore[arg-type]
        token=token,
        token_source=token_source,  # type: ignore[arg-type]
        token_ok=token_ok,
        min_priority=priority if priority in PRIORITIES else "default",  # type: ignore[arg-type]
        click_base=str(stored.get("click_base") or "").rstrip("/"),
        language=(await taal.default_language(session, settings))[0],
    )


async def save_config(
    session: AsyncSession,
    settings: Settings,
    *,
    url: str,
    topic: str,
    min_priority: Priority,
    token: str | None,
    clear_token: bool,
    click_base: str,
    actor: Any,
) -> None:
    row = await _row(session, KEY)
    value = {
        "url": url.strip().rstrip("/"),
        "topic": topic.strip(),
        "min_priority": min_priority,
        "click_base": click_base.strip().rstrip("/"),
    }
    if row is None:
        row = Setting(key=KEY, value=value, updated_by=actor)
        session.add(row)
    else:
        row.value = value
        row.updated_by = actor
    if clear_token:
        row.encrypted_value = None
    elif token:
        row.encrypted_value = encrypt(settings, token.strip())
    await session.commit()


async def remember_click_base(session: AsyncSession, base: str) -> None:
    """Het adres van het dashboard voor de Click-link, als er nog geen bewaard is."""
    row = await _row(session, KEY)
    if row is not None and (row.value or {}).get("click_base"):
        return
    value = dict(row.value or {}) if row else {}
    value["click_base"] = base.rstrip("/")
    if row is None:
        session.add(Setting(key=KEY, value=value))
    else:
        row.value = value
    await session.commit()


def _header(text: str) -> str:
    """HTTP-headers zijn latin-1; ntfy leest RFC 2047 voor de rest (é, ë, …)."""
    try:
        text.encode("latin-1")
        return text
    except UnicodeEncodeError:
        return "=?UTF-8?B?" + base64.b64encode(text.encode()).decode() + "?="


def _translate(text: str, language: str) -> str:
    return locales.translate(text, language, domain="meldingen") or text


async def send(
    config: Config,
    title: str,
    body: str,
    *,
    priority: Priority = "default",
    tags: str = "",
    path: str = "/",
    sequence_id: str | None = None,
    http: httpx.AsyncClient | None = None,
) -> tuple[bool, str | None]:
    """Eén melding sturen. Gooit nooit; geeft (gelukt, fout) terug. Fout zonder geheimen."""
    if not config.active:
        return False, "ntfy is niet ingesteld (geen token)"
    # In de standaardtaal van de installatie (locales/meldingen/<taal>.json), regel per regel.
    title = _translate(title, config.language)
    body = "\n".join(_translate(line, config.language) for line in body.split("\n"))
    headers = {
        "Authorization": f"Bearer {config.token}",
        "Title": _header(title[:200]),
        "Priority": priority,
    }
    if tags:
        headers["Tags"] = tags
    if sequence_id:
        headers["X-Sequence-ID"] = sequence_id
    if config.click_base:
        headers["Click"] = config.click_base + path
    url = f"{config.url}/{config.topic}"
    try:
        if http is not None:
            response = await http.post(
                url, content=body.encode(), headers=headers, timeout=TIMEOUT_S
            )
        else:
            async with httpx.AsyncClient(timeout=TIMEOUT_S) as client:
                response = await client.post(url, content=body.encode(), headers=headers)
    except httpx.HTTPError as exc:
        error = type(exc).__name__
        log.warning("ntfy_failed", error=error, url=config.url)
        return False, f"ntfy niet bereikbaar ({error})"
    if response.status_code >= 400:
        log.warning("ntfy_failed", status=response.status_code, url=config.url)
        hint = {401: "token ongeldig", 403: "token mag niet naar dit topic"}.get(
            response.status_code, "fout van de server"
        )
        return False, f"ntfy antwoordde {response.status_code} ({hint})"
    return True, None


def _now() -> datetime:
    return datetime.now(UTC)


def _ts(value: Any) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value)) if value else None
    except ValueError:
        return None


@dataclass
class _Raise:
    key: str
    problem: Problem
    reminder: bool
    count: int
    since: datetime | None


@dataclass
class _Resolve:
    key: str
    title: str
    path: str
    priority: Priority


@dataclass
class _Plan:
    raise_: list[_Raise] = field(default_factory=list)
    resolve: list[_Resolve] = field(default_factory=list)


async def update(
    session: AsyncSession,
    settings: Settings,
    *,
    problems: dict[str, Problem] | None = None,
    resolved: Iterable[str] = (),
    prefix: str | None = None,
    http: httpx.AsyncClient | None = None,
) -> int:
    """Problemen melden en afhandelen; geeft het aantal verstuurde meldingen terug.

    `problems`: wat nu fout is (sleutel → probleem). `resolved`: sleutels die nu weer goed zijn.
    `prefix`: alles met deze prefix dat niet in `problems` staat, is opgelost (voor een
    controle die alle hosts tegelijk bekijkt). Doet niets als de plugin uit staat of er geen
    token is. Gooit nooit.
    """
    problems = problems or {}
    try:
        if not await plugins.enabled(session, settings, PLUGIN):
            return 0
        config = await load_config(session, settings)
        if not config.active:
            return 0
        plan = await _plan(session, problems, set(resolved), prefix)
    except Exception as exc:  # nooit de aanroeper laten vallen
        log.warning("ntfy_state_failed", error=type(exc).__name__)
        await session.rollback()
        return 0
    return await _deliver(config, plan, http=http)


async def _plan(
    session: AsyncSession, problems: dict[str, Problem], resolved: set[str], prefix: str | None
) -> _Plan:
    now = _now()
    row = await _row(session, STATE_KEY, lock=True)
    state: dict[str, dict[str, Any]] = dict((row.value or {}).get("problems", {})) if row else {}
    if prefix is not None:
        resolved |= {k for k, v in state.items() if k.startswith(prefix) and v.get("open")}
    resolved -= set(problems)
    if not problems and not any((state.get(k) or {}).get("open") for k in resolved):
        await session.rollback()  # niets te doen: geen schrijfactie bij elke geslaagde job
        return _Plan()
    plan = _Plan()
    for key, problem in problems.items():
        entry = dict(state.get(key) or {})
        last = _ts(entry.get("last_sent"))
        if entry.get("open"):
            # Herhaling van een open probleem: tellen (bundelen), niet elke keer melden.
            count = int(entry.get("count") or 1) + 1
            quiet = (entry.get("sent") and last and now - last < REMIND_AFTER) or (
                not entry.get("sent") and last and now - last < FLAP_WINDOW
            )
            if quiet:
                state[key] = {**entry, "count": count}
                continue
            reminder = bool(entry.get("sent"))
            since = entry.get("since")
        elif last and now - last < FLAP_WINDOW:
            # Klapperen: net opgelost en alweer stuk. Wel open, maar geen nieuwe melding.
            state[key] = {
                **entry,
                "open": True,
                "sent": False,
                "title": problem.title,
                "count": int(entry.get("count") or 1) + 1,
            }
            continue
        else:
            count, reminder, since = 1, False, now.isoformat()
        plan.raise_.append(_Raise(key, problem, reminder, count, _ts(since)))
        state[key] = {
            "open": True,
            "sent": True,
            "title": problem.title,
            "path": problem.path,
            "priority": problem.priority,
            "count": count,
            "since": since,
            "last_sent": now.isoformat(),
        }
    for key in resolved:
        done_entry = state.get(key)
        if not done_entry or not done_entry.get("open"):
            continue
        entry = done_entry
        if entry.get("sent"):
            stored = str(entry.get("priority") or WARNING)
            plan.resolve.append(
                _Resolve(
                    key,
                    str(entry.get("title") or key),
                    str(entry.get("path") or "/"),
                    stored if stored in PRIORITIES else WARNING,  # type: ignore[arg-type]
                )
            )
        state[key] = {**entry, "open": False, "resolved_at": now.isoformat()}
    for key in list(state):
        entry = state[key]
        # Een api-fout heeft geen "opgelost"; na een dag gaat ze stil dicht.
        sent_at = _ts(entry.get("last_sent"))
        stale = sent_at is not None and now - sent_at > REMIND_AFTER
        if key.startswith("api:") and entry.get("open") and stale:
            entry = state[key] = {**entry, "open": False, "resolved_at": now.isoformat()}
        done = _ts(entry.get("resolved_at"))
        if not entry.get("open") and done and now - done > FORGET_AFTER:
            del state[key]
    value = {"problems": state}
    if row is None:
        session.add(Setting(key=STATE_KEY, value=value))
    else:
        row.value = value
    await session.commit()
    return plan


def _local(moment: datetime) -> str:
    return moment.astimezone(_TZ).strftime("%d/%m %H:%M")


async def _deliver(config: Config, plan: _Plan, *, http: httpx.AsyncClient | None) -> int:
    """Problemen met hun vaste ID; "Opgelost" (prioriteit 1) met dezelfde ID, alleen voor wat
    echt gemeld werd (dus niet onder de minimale prioriteit)."""
    sent = 0
    minimum = PRIORITIES[config.min_priority]
    raises = [r for r in plan.raise_ if PRIORITIES[r.problem.priority] >= minimum]
    if len(raises) > MAX_SINGLE:
        top = max(raises, key=lambda r: PRIORITIES[r.problem.priority]).problem
        body = "\n".join(f"- {r.problem.title} ({problem_id(r.key)})" for r in raises)
        ok, _ = await send(
            config,
            f"cssthema: {len(raises)} problemen",
            body,
            priority=top.priority,
            tags=top.tags,
            path=top.path,
            http=http,
        )
        sent += ok
    else:
        for item in raises:
            problem = item.problem
            title = f"Nog steeds: {problem.title}" if item.reminder else problem.title
            body = problem.body
            if item.reminder and item.since is not None:
                body += f"\n\n{item.count} keer sinds {_local(item.since)}."
            body += f"\nProbleem-ID: {problem_id(item.key)}"
            ok, _ = await send(
                config,
                title,
                body,
                priority=problem.priority,
                tags=problem.tags,
                path=problem.path,
                sequence_id=problem_id(item.key),
                http=http,
            )
            sent += ok
    resolves = [r for r in plan.resolve if PRIORITIES[r.priority] >= minimum]
    if len(resolves) > MAX_SINGLE:
        body = "\n".join(f"- {r.title} ({problem_id(r.key)})" for r in resolves)
        ok, _ = await send(
            config,
            f"Opgelost: {len(resolves)} problemen",
            body,
            priority=OK,
            tags="white_check_mark,cssthema",
            path="/",
            http=http,
        )
        sent += ok
    else:
        for solved in resolves:
            ok, _ = await send(
                config,
                f"Opgelost: {solved.title}",
                f"Weer in orde.\nProbleem-ID: {problem_id(solved.key)}",
                priority=OK,
                tags="white_check_mark,cssthema",
                path=solved.path,
                sequence_id=problem_id(solved.key),
                http=http,
            )
            sent += ok
    return sent


async def open_problems(session: AsyncSession) -> list[dict[str, Any]]:
    row = await _row(session, STATE_KEY)
    state = (row.value or {}).get("problems", {}) if row else {}
    return sorted(
        (
            {"key": key, "title": str(v.get("title") or key), "since": v.get("since")}
            for key, v in state.items()
            if v.get("open")
        ),
        key=lambda item: str(item["since"] or ""),
    )


async def report(
    sessionmaker: async_sessionmaker[AsyncSession],
    settings: Settings,
    *,
    problems: dict[str, Problem] | None = None,
    resolved: Iterable[str] = (),
    prefix: str | None = None,
) -> int:
    """`update` met een eigen sessie; gooit nooit."""
    try:
        async with sessionmaker() as session:
            return await update(
                session, settings, problems=problems, resolved=resolved, prefix=prefix
            )
    except Exception as exc:
        log.warning("ntfy_report_failed", error=type(exc).__name__)
        return 0


def report_later(
    sessionmaker: async_sessionmaker[AsyncSession],
    settings: Settings,
    **kwargs: Any,
) -> None:
    """Op de achtergrond melden, zodat een request er niet op wacht (bv. een 500)."""
    try:
        task = asyncio.get_running_loop().create_task(report(sessionmaker, settings, **kwargs))
    except RuntimeError:
        return
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


# Sleutels en problemen die de rest van cssthema gebruikt. Alleen functionele zaken van
# cssthema zelf: dienst plat, back-ups, schijf en dergelijke meldt ClusterForge.


def worker_failed(job: str, exc: BaseException) -> dict[str, Problem]:
    return {
        f"worker:{job}": Problem(
            f"cssthema: worker-job {job} mislukt",
            f"De job {job} faalde met {type(exc).__name__}. Details in het logboek van "
            "cf-cssthema-worker.",
            priority=WARNING,
            tags="warning,gear",
            path="/settings",
        )
    }


def api_failed(path: str, exc: BaseException) -> dict[str, Problem]:
    name = type(exc).__name__
    return {
        f"api:{name}": Problem(
            "cssthema: fout in de api",
            f"Onverwachte fout {name} op {path[:120]}. Details in het logboek van cf-cssthema-api.",
            priority=WARNING,
            tags="warning,boom",
            path="/settings",
        )
    }


def theme_broken(hostname: str, missing: Iterable[str]) -> dict[str, Problem]:
    count = len(list(missing))
    return {
        f"thema:{hostname}": Problem(
            f"cssthema: thema van {hostname} breekt",
            f"Na een app-update vindt het thema {count} selector(s) niet meer terug. "
            "Open Hosts om het verschil te zien.",
            priority=DEGRADED,
            tags="art,warning",
            path="/hosts",
        )
    }


def publish_key(slug: str) -> str:
    return f"publicatie:{slug}"


def publish_failed(slug: str, what: str) -> dict[str, Problem]:
    return {
        publish_key(slug): Problem(
            f"cssthema: publicatie van {slug} bereikt de apps niet",
            f"Het thema {slug} is gepubliceerd, maar {what}. De apps krijgen mogelijk nog de "
            "oude CSS; publiceer opnieuw of kijk in het logboek van cf-cssthema-api.",
            priority=DEGRADED,
            tags="art,warning",
            path="/themes",
        )
    }


SSO_KEY = "authentik:koppeling"
# Alleen fouten van de koppeling zelf; geen account, geen groep, geweigerd, verlopen, ... gaan
# over één gebruiker en zijn geen probleem van cssthema.


def sso_is_problem(code: str, message: str) -> bool:
    """Wijst de fout op de koppeling zelf? Een geweigerde code (`invalid_grant`, bv. terug-knop)
    gaat over één poging; alleen een geweigerde client (401, `invalid_client`) telt."""
    if code == "provider_onbereikbaar":
        return True
    return code == "token_geweigerd" and ("invalid_client" in message or " gaf 401" in message)


def sso_failed(code: str) -> dict[str, Problem]:
    reason = {
        "provider_onbereikbaar": "Authentik is niet bereikbaar (issuer of netwerk)",
        "token_geweigerd": "Authentik weigert de code of het token (client-ID of secret?)",
    }.get(code, code)
    return {
        SSO_KEY: Problem(
            "cssthema: Authentik-koppeling faalt",
            f"{reason}. Aanmelden met Authentik werkt niet; lokaal aanmelden wel. "
            "Controleer Beheer > Authentik (Verbinding testen).",
            priority=DEGRADED,
            tags="key,warning",
            path="/settings",
        )
    }
