"""Plugin ntfy: meldingen naar de centrale ntfy-server (Beheer > Meldingen (ntfy)).

Wat er gemeld wordt (geen ruis, Jonas wil rust):

- een mislukte back-up (`high`), en "opgelost" als de volgende weer lukt (`cssthema-melding`,
  vanuit de back-up van ClusterForge);
- een fout in de worker (`high`) of een onverwachte fout in de api (`high`), opgelost zodra
  dezelfde worker-job weer lukt;
- een app-update die een thema breekt (hostcontrole, `high`), opgelost als het thema weer past.

Instellingen, per veld: de omgeving wint (NTFY_URL, NTFY_TOKEN, NTFY_TOPIC, zoals ClusterForge
ze zet), anders wat een admin in het dashboard bewaarde, anders de standaard. Het token staat in
de database alleen versleuteld en gaat nooit terug naar de browser, de log of een melding.
Zonder token staat melden uit; ntfy plat of traag (max 5 s) laat nooit een request of job
falen. Staat de plugin uit, dan doet dit niets: geen request naar ntfy, geen schrijfacties.

Ontdubbelen: een probleem wordt één keer gemeld en pas na 24 uur herinnerd; komt hetzelfde
probleem binnen het uur na "opgelost" terug, dan geen nieuwe melding (klapperen). De toestand
staat in de tabel `settings` (sleutel `ntfy.status`), gedeeld door alle nodes.
"""

import asyncio
import base64
import os
import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

import httpx
import structlog
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from cssthema import plugins
from cssthema.config import Settings
from cssthema.db.models import Setting
from cssthema.services.sso_settings import SecretUnreadableError

log = structlog.get_logger(__name__)

PLUGIN = "ntfy"
KEY = "ntfy"
STATE_KEY = "ntfy.status"
DEFAULT_URL = "http://192.168.109.10"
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
Source = Literal["omgeving", "dashboard", "standaard", "geen"]

_TOPIC_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_tasks: set[asyncio.Task[Any]] = set()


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

    @property
    def active(self) -> bool:
        return bool(self.url and self.topic and self.token)


@dataclass(frozen=True)
class Problem:
    title: str
    body: str
    priority: Priority = "high"
    tags: str = "warning,cssthema"
    path: str = "/"


def valid_topic(topic: str) -> bool:
    return bool(_TOPIC_RE.match(topic))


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


async def send(
    config: Config,
    title: str,
    body: str,
    *,
    priority: Priority = "default",
    tags: str = "",
    path: str = "/",
    http: httpx.AsyncClient | None = None,
) -> tuple[bool, str | None]:
    """Eén melding sturen. Gooit nooit; geeft (gelukt, fout) terug. Fout zonder geheimen."""
    if not config.active:
        return False, "ntfy is niet ingesteld (geen token)"
    headers = {
        "Authorization": f"Bearer {config.token}",
        "Title": _header(title[:200]),
        "Priority": priority,
    }
    if tags:
        headers["Tags"] = tags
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
class _Plan:
    raise_: list[tuple[str, Problem, bool]] = field(default_factory=list)  # key, problem, reminder
    resolve: list[tuple[str, str, str]] = field(default_factory=list)  # key, title, path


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
            if entry.get("sent") and last and now - last < REMIND_AFTER:
                continue
            if not entry.get("sent") and last and now - last < FLAP_WINDOW:
                continue
            plan.raise_.append((key, problem, bool(entry.get("sent"))))
        elif last and now - last < FLAP_WINDOW:
            # Klapperen: net opgelost en alweer stuk. Wel open, maar geen nieuwe melding.
            state[key] = {**entry, "open": True, "sent": False, "title": problem.title}
            continue
        else:
            plan.raise_.append((key, problem, False))
        state[key] = {
            "open": True,
            "sent": True,
            "title": problem.title,
            "path": problem.path,
            "since": entry.get("since") if entry.get("open") else now.isoformat(),
            "last_sent": now.isoformat(),
        }
    for key in resolved:
        done_entry = state.get(key)
        if not done_entry or not done_entry.get("open"):
            continue
        entry = done_entry
        if entry.get("sent"):
            title = str(entry.get("title") or key)
            plan.resolve.append((key, title, str(entry.get("path") or "/")))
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


async def _deliver(config: Config, plan: _Plan, *, http: httpx.AsyncClient | None) -> int:
    sent = 0
    minimum = PRIORITIES[config.min_priority]
    raises = [(k, p, r) for k, p, r in plan.raise_ if PRIORITIES[p.priority] >= minimum]
    if len(raises) > MAX_SINGLE:
        top = max(raises, key=lambda item: PRIORITIES[item[1].priority])[1]
        body = "\n".join(f"- {p.title}" for _, p, _ in raises)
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
        for _, problem, reminder in raises:
            title = ("Nog steeds: " if reminder else "") + problem.title
            ok, _ = await send(
                config,
                title,
                problem.body,
                priority=problem.priority,
                tags=problem.tags,
                path=problem.path,
                http=http,
            )
            sent += ok
    if PRIORITIES["default"] >= minimum and plan.resolve:
        if len(plan.resolve) > MAX_SINGLE:
            body = "\n".join(f"- {title}" for _, title, _ in plan.resolve)
            ok, _ = await send(
                config,
                f"Opgelost: {len(plan.resolve)} problemen",
                body,
                tags="white_check_mark,cssthema",
                path="/",
                http=http,
            )
            sent += ok
        else:
            for _, title, path in plan.resolve:
                ok, _ = await send(
                    config,
                    f"Opgelost: {title}",
                    "Weer in orde.",
                    tags="white_check_mark,cssthema",
                    path=path,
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


# Sleutels en problemen die de rest van cssthema gebruikt.


def backup_failed(reason: str) -> dict[str, Problem]:
    reason = re.sub(r"[^\w .,:()/-]", "", reason)[:200] or "zie het logboek van de back-up"
    return {
        "backup": Problem(
            "cssthema: back-up mislukt",
            f"De nachtelijke back-up is mislukt: {reason}. Kijk in ClusterForge (cluster "
            "cssthema, commando Back-ups op deze node / Logboek).",
            priority="high",
            tags="floppy_disk,warning",
            path="/settings",
        )
    }


def worker_failed(job: str, exc: BaseException) -> dict[str, Problem]:
    return {
        f"worker:{job}": Problem(
            f"cssthema: worker-job {job} mislukt",
            f"De job {job} faalde met {type(exc).__name__}. Details in het logboek van "
            "cf-cssthema-worker.",
            priority="high",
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
            priority="high",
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
            priority="high",
            tags="art,warning",
            path="/hosts",
        )
    }
