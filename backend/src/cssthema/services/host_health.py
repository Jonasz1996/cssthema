"""Gezondheid per proxy host (stappenplan C3).

Drie bronnen, samen op de Hosts-pagina:

- **Laatst geladen**: `/host/<host>.css` noteert in Redis wanneer een browser hem ophaalde
  (via de nginx-cache hoogstens ± 1 keer per minuut). Zo zie je welke hosts de regel echt
  gebruiken, ook hosts zonder eigen koppeling (die `*` volgen).
- **Ontbrekende onderdelen**: thema's of scripts in een koppeling die niet (meer) bestaan.
- **Controle**: cssthema haalt `https://<host>/` op zoals een browser en kijkt of de regel in
  de HTML staat en of de CSP van de app het CSS-domein toelaat. Dagelijks via de worker en met
  de knop *Alles controleren*; hosts met een eigen koppeling en geïmporteerde diensten (nooit
  namen van buitenaf, zie `check_hostnames`).
"""

import asyncio
import hashlib
import inspect
import json
import time
from collections.abc import Awaitable, Callable, Collection, Iterable
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urljoin, urlsplit

import httpx
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from cssthema import __version__, locales
from cssthema.config import Settings
from cssthema.domain import host_health as domain
from cssthema.domain import theme_drift
from cssthema.domain.hosts import (
    DEFAULT_HOST,
    HOSTNAME_RE,
    per_app_fingerprint,
    per_app_marker,
)
from cssthema.logging import get_logger
from cssthema.repositories import hosts as host_repo
from cssthema.services import ntfy, taal

log = get_logger(__name__)

# Sorted sets hostnaam → unix-tijd: alle geladen hosts, en apart die zonder eigen koppeling.
SEEN_KEY = "hosts:last-seen"
SEEN_UNKNOWN_KEY = "hosts:last-seen:unknown"
# Tot en met ronde 3: één hash hostnaam → unix-tijd (zie migrate_legacy_seen).
LEGACY_SEEN_KEY = "hosts:seen"
MAX_SEEN = 2000
SEEN_UNKNOWN_MAX_AGE_S = 30 * 24 * 3600
CHECK_KEY = "hosts:check"
CHECK_META_KEY = "hosts:check:meta"
CHECK_LOCK_KEY = "hosts:check:lock"
# Thema-drift (breekt een app-update het thema?): per host de basispagina en de laatst geziene.
DRIFT_BASELINE_KEY = "hosts:drift:baseline"
DRIFT_LAST_KEY = "hosts:drift:last"
# Geschiedenis van meldingen (nieuwste eerst), begrensd.
DRIFT_HISTORY_KEY = "hosts:drift:history"
DRIFT_HISTORY_MAX = 500
WEBHOOK_TIMEOUT_S = 5.0
# Bundels van de app (voor single-page apps): alleen van de host zelf, begrensd.
MAX_BUNDLES = 15
MAX_BUNDLE_BYTES = 4 * 1024 * 1024
CHECK_LOCK_TTL_S = 600
CHECK_CONCURRENCY = 8
CHECK_TIMEOUT_S = 8.0
MAX_REDIRECTS = 4
MAX_HTML_BYTES = 1024 * 1024
# Zoals een browser die een pagina opent: de regel maakt Accept-Encoding alleen leeg bij een
# Accept met text/html, en een app die comprimeert, comprimeert dan ook voor de controle. Geen
# br of zstd: zonder extra pakketten pakt httpx alleen gzip en deflate uit.
CHECK_HEADERS = {
    "User-Agent": f"cssthema/{__version__} (gezondheidscheck)",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Encoding": "gzip, deflate",
}
# Tweede vraag bij een gecomprimeerde pagina zonder thema: zonder compressie (zie check_host).
IDENTITY_HEADERS = {"Accept-Encoding": "identity"}
REDIS_TIMEOUT_S = 0.5
# Een header die alleen de nginx-refresh van cssthema zelf meestuurt: die telt niet als geladen.
REFRESH_HEADER = "X-Cssthema-Refresh"


async def _r[T](value: Awaitable[T] | T) -> T:
    """redis-py typeert hash-commando's als `Awaitable[T] | T`; async is het altijd het eerste."""
    return await value if inspect.isawaitable(value) else value


# --- laatst geladen -------------------------------------------------------------------------


async def record_seen(redis: Redis, hostname: str, *, known: bool = False) -> None:
    """Noteert dat een browser `/host/<hostname>.css` ophaalde; fouten negeren we.

    Iedereen kan /host/<verzonnen naam>.css opvragen. Namen zonder eigen koppeling (`known`
    False) staan daarom ook in een begrensde lijst: is die vol, dan vallen eerst namen ouder
    dan 30 dagen weg, daarna de oudste. Zo vult niemand de lijst blijvend (nieuwe hosts komen
    er altijd bij), en een host met een eigen koppeling valt er nooit uit.
    """
    if hostname == DEFAULT_HOST or not HOSTNAME_RE.fullmatch(hostname):
        return
    now = round(time.time(), 3)  # ms: zo is 'de oudste' ook binnen één seconde duidelijk
    try:
        async with asyncio.timeout(REDIS_TIMEOUT_S):
            pipe = redis.pipeline(transaction=True)
            pipe.zadd(SEEN_KEY, {hostname: now})
            if known:
                pipe.zrem(SEEN_UNKNOWN_KEY, hostname)
            else:
                pipe.zadd(SEEN_UNKNOWN_KEY, {hostname: now})
                pipe.zcard(SEEN_UNKNOWN_KEY)
            results = await pipe.execute()
            if not known and int(results[-1]) > MAX_SEEN:
                await _prune_unknown(redis, now, int(results[-1]))
    except Exception as exc:
        log.debug("host_seen_record_failed", hostname=hostname, error=repr(exc))


async def _prune_unknown(redis: Redis, now: float, count: int) -> None:
    oldest = await _r(redis.zrange(SEEN_UNKNOWN_KEY, 0, count - MAX_SEEN - 1))
    expired = await _r(redis.zrangebyscore(SEEN_UNKNOWN_KEY, "-inf", now - SEEN_UNKNOWN_MAX_AGE_S))
    victims = list(dict.fromkeys([*oldest, *expired]))
    if victims:
        pipe = redis.pipeline(transaction=True)
        pipe.zrem(SEEN_UNKNOWN_KEY, *victims)
        pipe.zrem(SEEN_KEY, *victims)
        await pipe.execute()


async def migrate_legacy_seen(redis: Redis, bound: Collection[str]) -> None:
    """Eenmalig: zet de oude hash `hosts:seen` over naar de sorted sets en wist hem.

    Anders krijgt na de update elke eigen koppeling 'nooit (recent) geladen' tot een browser
    de app weer opent. NX: een nieuwere tijd van record_seen blijft staan. Namen zonder eigen
    koppeling gaan ook in de begrensde lijst (die ruimt record_seen op).
    """
    try:
        async with asyncio.timeout(REDIS_TIMEOUT_S * 4):
            raw = await _r(redis.hgetall(LEGACY_SEEN_KEY))
            if not raw:
                return
            scores: dict[str, float] = {}
            for key, value in raw.items():
                try:
                    name = key.decode() if isinstance(key, bytes) else str(key)
                    scores[name] = float(value)
                except (ValueError, UnicodeDecodeError):
                    continue
            unknown = {name: at for name, at in scores.items() if name not in bound}
            pipe = redis.pipeline(transaction=True)
            if scores:
                pipe.zadd(SEEN_KEY, scores, nx=True)
            if unknown:
                pipe.zadd(SEEN_UNKNOWN_KEY, unknown, nx=True)
            pipe.delete(LEGACY_SEEN_KEY)
            await pipe.execute()
        log.info("host_seen_migrated", hosts=len(scores))
    except Exception as exc:
        log.warning("host_seen_migrate_failed", error=repr(exc))


async def seen(redis: Redis) -> dict[str, datetime]:
    try:
        async with asyncio.timeout(REDIS_TIMEOUT_S * 4):
            raw = await _r(redis.zrange(SEEN_KEY, 0, -1, withscores=True))
    except Exception as exc:
        log.warning("host_seen_read_failed", error=repr(exc))
        return {}
    result = {}
    for key, value in raw:
        try:
            name = key.decode() if isinstance(key, bytes) else str(key)
            result[name] = datetime.fromtimestamp(int(value), UTC)
        except (ValueError, UnicodeDecodeError):
            continue
    return result


async def forget_seen(redis: Redis, hostnames: Iterable[str]) -> None:
    names = list(hostnames)
    if names:
        pipe = redis.pipeline(transaction=True)
        pipe.zrem(SEEN_KEY, *names)
        pipe.zrem(SEEN_UNKNOWN_KEY, *names)
        await pipe.execute()


# --- controle ---------------------------------------------------------------------------------


async def check_results(redis: Redis) -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    """(resultaat per host, meta met started_at/finished_at/running)."""
    try:
        async with asyncio.timeout(REDIS_TIMEOUT_S * 4):
            raw, meta_raw, running = await asyncio.gather(
                _r(redis.hgetall(CHECK_KEY)),
                redis.get(CHECK_META_KEY),
                redis.exists(CHECK_LOCK_KEY),
            )
    except Exception as exc:
        log.warning("host_check_read_failed", error=repr(exc))
        return {}, {"running": False}
    results: dict[str, dict[str, Any]] = {}
    for key, value in raw.items():
        try:
            name = key.decode() if isinstance(key, bytes) else str(key)
            results[name] = json.loads(value)
        except (ValueError, UnicodeDecodeError):
            continue
    meta: dict[str, Any] = {}
    if meta_raw:
        try:
            meta = json.loads(meta_raw)
        except ValueError:
            meta = {}
    meta["running"] = bool(running)
    return results, meta


def check_hostnames(
    bindings: Iterable[tuple[str, bool]], service_hosts: Iterable[str], excluded: Iterable[str]
) -> list[str]:
    """Welke hosts de controle opent: elke eigen, ingeschakelde koppeling, en de hostnamen van
    geïmporteerde diensten zonder eigen koppeling als `*` aan staat (die volgen `*`).

    Nooit namen die alleen uit 'laatst geladen' komen: die kan iedereen verzinnen. Ook nooit
    de hosts die niets krijgen (dashboard, CSS-domein, EXCLUDED_HOSTS).
    """
    enabled = dict(bindings)
    skip = set(excluded)
    names = [name for name, on in enabled.items() if on and name != DEFAULT_HOST]
    if enabled.get(DEFAULT_HOST):
        names += [name for name in service_hosts if name not in enabled]
    return [name for name in dict.fromkeys(names) if name not in skip]


def check_client(*, transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    """HTTP-client van de controle; `transport` is voor tests."""
    return httpx.AsyncClient(
        verify=False,  # noqa: S501 (alleen HTML lezen; interne certificaten mogen)
        follow_redirects=False,
        timeout=CHECK_TIMEOUT_S,
        headers=CHECK_HEADERS,
        transport=transport,
    )


async def run_check(
    sessionmaker: async_sessionmaker[AsyncSession],
    redis: Redis,
    settings: Settings,
    *,
    fetch: Callable[[str], Awaitable[dict[str, Any]]] | None = None,
    theme_css: Callable[[str], Awaitable[str]] | None = None,
    webhook_client: httpx.AsyncClient | None = None,
    bundle_texts: Callable[[str, theme_drift.Page], Awaitable[list[str]]] | None = None,
    lock_held: bool = False,
    only: Collection[str] | None = None,
) -> int:
    """Controleert de hosts van `check_hostnames`; geeft het aantal terug.

    `only` (R3-2): alleen deze hosts (voor zover ze gecontroleerd worden); de resultaten van de
    andere hosts blijven dan staan.

    `fetch` (hostnaam → resultaat) en `theme_css` (hostnaam → CSS) zijn voor tests; standaard
    een echte HTTP-controle en de bundel die `/host/<host>.css` ook geeft.
    """
    if not lock_held and not await redis.set(CHECK_LOCK_KEY, "1", nx=True, ex=CHECK_LOCK_TTL_S):
        return 0
    started = datetime.now(UTC)
    try:
        async with sessionmaker() as session:
            bindings = await host_repo.list_bindings(session)
            services = await host_repo.service_hostnames(session)
            versions = await host_repo.agent_versions(session)
        hostnames = check_hostnames(
            [(b.hostname, b.enabled) for b in bindings], services, settings.never_inject_hosts
        )
        if only is not None:
            wanted = set(only)
            hostnames = [name for name in hostnames if name in wanted]
        await redis.set(
            CHECK_META_KEY, json.dumps({"started_at": started.isoformat(), "finished_at": None})
        )
        async with check_client() as http:
            check = fetch or (lambda name: check_host(http, name, settings.public_base_url))
            semaphore = asyncio.Semaphore(CHECK_CONCURRENCY)

            async def one(name: str) -> tuple[str, dict[str, Any]]:
                async with semaphore:
                    try:
                        return name, await check(name)
                    except Exception as exc:  # nooit de hele controle laten vallen
                        log.warning("host_check_failed", hostname=name, error=repr(exc))
                        verdict = domain.Verdict(
                            domain.Level.ERROR, domain.Code.UNREACHABLE, "Controle mislukt."
                        )
                        return name, _result(verdict, None)

            results = await asyncio.gather(*(one(name) for name in hostnames))
            results = per_app_check(results, {b.hostname: (b.styles, b.scripts) for b in bindings})
            previous, _ = await check_results(redis)
            themes = theme_css or (lambda name: _host_css(sessionmaker, redis, settings, name))
            bundles = bundle_texts or (lambda name, page: fetch_bundles(http, name, page))
            results = await apply_drift(redis, results, themes, bundles, versions)
            language = await _installation_language(sessionmaker, settings)
            await notify(settings, previous, results, http=webhook_client, language=language)
            await notify_ntfy(sessionmaker, settings, results, partial=only is not None)
            await record_history(redis, drift_changes(previous, results))
        pipe = redis.pipeline(transaction=True)
        if only is None:
            pipe.delete(CHECK_KEY)
        if results:
            pipe.hset(CHECK_KEY, mapping={name: json.dumps(r) for name, r in results})
        pipe.set(
            CHECK_META_KEY,
            json.dumps(
                {"started_at": started.isoformat(), "finished_at": datetime.now(UTC).isoformat()}
            ),
        )
        await pipe.execute()
        log.info("host_check_done", hosts=len(results))
        return len(results)
    finally:
        await redis.delete(CHECK_LOCK_KEY)


async def start_check(
    sessionmaker: async_sessionmaker[AsyncSession],
    redis: Redis,
    settings: Settings,
    tasks: set[asyncio.Task[Any]],
    only: Collection[str] | None = None,
) -> bool:
    """Start de controle op de achtergrond (alle hosts, of alleen `only`); False als er al een
    loopt."""
    if not await redis.set(CHECK_LOCK_KEY, "1", nx=True, ex=CHECK_LOCK_TTL_S):
        return False
    task = asyncio.create_task(run_check(sessionmaker, redis, settings, lock_held=True, only=only))
    tasks.add(task)
    task.add_done_callback(tasks.discard)
    return True


async def check_host(
    http: httpx.AsyncClient, hostname: str, public_base_url: str
) -> dict[str, Any]:
    url = f"https://{hostname}/"
    try:
        for _ in range(MAX_REDIRECTS + 1):
            async with http.stream("GET", url) as response:
                if response.is_redirect:
                    location = response.headers.get("location", "")
                    if not location or domain.is_login_redirect(hostname, urljoin(url, location)):
                        verdict = domain.Verdict(
                            domain.Level.UNKNOWN,
                            domain.Code.LOGIN,
                            "Doorgestuurd naar een login (Authentik): de pagina zelf is niet "
                            "te controleren. Kijk naar 'laatst geladen'.",
                        )
                        return _result(verdict, response.status_code)
                    url = urljoin(url, location)
                    if urlsplit(url).scheme not in ("http", "https"):
                        break
                    continue
                body = await _read_limited(response)  # httpx pakt gzip/deflate al uit
                encoding = response.headers.get("content-encoding")
                status = response.status_code
                is_html = "html" in response.headers.get("content-type", "").lower()
                page = (
                    theme_drift.parse_page(body, urlsplit(public_base_url).hostname)
                    if is_html and status < 400
                    else None
                )
                verdict = domain.classify(
                    hostname,
                    public_base_url,
                    status=status,
                    content_type=response.headers.get("content-type", ""),
                    csp=response.headers.get("content-security-policy"),
                    html=body,
                )
            # NPM comprimeert met `gzip on` ook zelf, dus gzip zegt niet wie comprimeerde. Staat
            # het thema er zonder compressie wél, dan was het de app (en de oude regel).
            if (
                verdict.code is domain.Code.NO_RULE
                and domain.is_compressed(encoding)
                and await _theme_without_compression(http, url, hostname, public_base_url)
            ):
                verdict = domain.no_rule_compressed(str(encoding))
                return _result(verdict, status, content_encoding=encoding, page=page)
            result = _result(verdict, status, page=page)
            if verdict.code is domain.Code.PER_APP_RULE:
                result[PER_APP_FIELD] = per_app_marker(body)
            return result
        verdict = domain.Verdict(domain.Level.ERROR, domain.Code.HTTP_ERROR, "Te veel redirects.")
        return _result(verdict, None)
    except httpx.HTTPError as exc:
        verdict = domain.Verdict(
            domain.Level.ERROR,
            domain.Code.UNREACHABLE,
            f"Niet bereikbaar vanaf cssthema ({type(exc).__name__}).",
        )
        return _result(verdict, None)


async def _theme_without_compression(
    http: httpx.AsyncClient, url: str, hostname: str, public_base_url: str
) -> bool:
    try:
        async with http.stream("GET", url, headers=IDENTITY_HEADERS) as response:
            content_type = response.headers.get("content-type", "").lower()
            if response.is_redirect or "html" not in content_type:
                return False
            return domain.has_theme(hostname, public_base_url, await _read_limited(response))
    except httpx.HTTPError:
        return False


async def _read_limited(response: httpx.Response) -> str:
    chunks: list[bytes] = []
    size = 0
    async for chunk in response.aiter_bytes():
        chunks.append(chunk)
        size += len(chunk)
        if size >= MAX_HTML_BYTES:
            break
    return b"".join(chunks).decode(response.encoding or "utf-8", errors="replace")


def _result(
    verdict: domain.Verdict,
    status: int | None,
    *,
    content_encoding: str | None = None,
    page: theme_drift.Page | None = None,
) -> dict[str, Any]:
    data: dict[str, Any] = {k: str(v) for k, v in asdict(verdict).items()}
    data["http_status"] = status
    data["checked_at"] = datetime.now(UTC).isoformat()
    data["content_encoding"] = content_encoding or None
    if page is not None:
        data[PAGE_FIELD] = page.to_json()  # run_check haalt dit er weer uit (zie apply_drift)
    return data


PAGE_FIELD = "_page"
PER_APP_FIELD = "per_app"


def per_app_check(
    results: Iterable[tuple[str, dict[str, Any]]],
    bindings: dict[str, tuple[Iterable[str], Iterable[str]]],
) -> list[tuple[str, dict[str, Any]]]:
    """Klopt het vaste blok (NPM-config per host) nog met de koppeling (eigen rij of `*`)?

    `bindings`: hostnaam → (thema's, scripts). De vingerafdruk in de pagina komt van het blok
    dat je kopieerde; is de koppeling sindsdien veranderd, dan wordt het oordeel een
    waarschuwing.
    """
    out: list[tuple[str, dict[str, Any]]] = []
    for name, result in results:
        found = result.get(PER_APP_FIELD)
        binding = bindings.get(name) or bindings.get(DEFAULT_HOST)
        if found and binding is not None:
            styles, scripts = (list(map(str, part)) for part in binding)
            expected = per_app_fingerprint(styles, scripts)
            if found != expected:
                verdict = domain.per_app_outdated(str(found), expected)
                result = {**result, "level": str(verdict.level), "detail": verdict.detail}
        out.append((name, result))
    return out


# --- thema-drift: breekt een app-update het thema? ---------------------------------------------


async def _host_css(
    sessionmaker: async_sessionmaker[AsyncSession], redis: Redis, settings: Settings, name: str
) -> str:
    """De CSS die de host via `/host/<host>.css` krijgt (eigen koppeling of `*`)."""
    from cssthema.services import host_service
    from cssthema.services.css_delivery import CssDelivery

    delivery = CssDelivery(redis, None, "", sessionmaker)
    return await host_service.render(delivery, settings, name, kind="css")


async def _load_pages(redis: Redis, key: str) -> dict[str, theme_drift.Page]:
    raw = await _r(redis.hgetall(key))
    pages: dict[str, theme_drift.Page] = {}
    for name, value in raw.items():
        try:
            host = name.decode() if isinstance(name, bytes) else str(name)
            pages[host] = theme_drift.Page.from_json(json.loads(value))
        except (ValueError, UnicodeDecodeError, AttributeError):
            continue
    return pages


async def apply_drift(
    redis: Redis,
    results: list[tuple[str, dict[str, Any]]],
    theme_css: Callable[[str], Awaitable[str]],
    bundle_texts: Callable[[str, theme_drift.Page], Awaitable[list[str]]] | None = None,
    agent_versions: dict[str, str] | None = None,
) -> list[tuple[str, dict[str, Any]]]:
    """Vult per resultaat `drift` in (vergelijking met de basis) en werkt de basis bij.

    `agent_versions` (hostnaam → versie) komt van ClusterForge-agents en gaat voor op de versie
    die we uit de pagina raden.

    `bundle_texts` geeft de scripts/stylesheets van de app; die halen we alleen op als de app
    veranderde (of de basis ze nog niet had), anders nemen we over wat de basis vond.
    """
    baselines = await _load_pages(redis, DRIFT_BASELINE_KEY)
    # Veel hosts delen dezelfde bundel (`*`): de CSS één keer ontleden, buiten de event loop.
    token_cache: dict[str, frozenset[str]] = {}

    async def tokens_for(css: str) -> frozenset[str]:
        key = hashlib.sha256(css.encode()).hexdigest()
        if key not in token_cache:
            token_cache[key] = await asyncio.to_thread(theme_drift.theme_tokens, css)
        return token_cache[key]

    new_baselines: dict[str, str] = {}
    last: dict[str, str] = {}
    out: list[tuple[str, dict[str, Any]]] = []
    for name, result in results:
        raw_page = result.pop(PAGE_FIELD, None)
        if raw_page is None:
            out.append((name, result))
            continue
        page = theme_drift.Page.from_json(raw_page)
        if agent_versions and agent_versions.get(name):
            page = page.with_reported_version(agent_versions[name])
        try:
            tokens = await tokens_for(await theme_css(name))
        except Exception as exc:
            log.warning("theme_drift_css_failed", hostname=name, error=repr(exc))
            tokens = frozenset()
        baseline = baselines.get(name)
        if bundle_texts is not None and tokens:
            if (
                baseline is not None
                and baseline.asset_tokens is not None
                and baseline.fingerprint == page.fingerprint
            ):
                page = page.with_asset_tokens(baseline.asset_tokens)
            else:
                try:
                    texts = await bundle_texts(name, page)
                    found = await asyncio.to_thread(theme_drift.tokens_in_text, tokens, texts)
                    page = page.with_asset_tokens(found)
                except Exception as exc:
                    log.warning("theme_drift_bundles_failed", hostname=name, error=repr(exc))
        drift = (
            theme_drift.compare(baseline, page, tokens)
            if baseline is not None
            else theme_drift.first(page, tokens)
        )
        result["drift"] = drift.to_json()
        new_baselines[name] = json.dumps(theme_drift.next_baseline(baseline, page, drift).to_json())
        last[name] = json.dumps(page.to_json())
        out.append((name, result))
    if new_baselines:
        pipe = redis.pipeline(transaction=True)
        pipe.hset(DRIFT_BASELINE_KEY, mapping=new_baselines)
        pipe.hset(DRIFT_LAST_KEY, mapping=last)
        await pipe.execute()
    return out


async def fetch_bundles(
    http: httpx.AsyncClient, hostname: str, page: theme_drift.Page
) -> list[str]:
    """De scripts/stylesheets van de app op `hostname` (alleen die host, begrensd)."""
    base = f"https://{hostname}/"
    texts: list[str] = []
    for asset in page.assets[:MAX_BUNDLES]:
        url = urljoin(base, asset)
        parts = urlsplit(url)
        if parts.scheme not in ("http", "https") or (parts.hostname or "").lower() != hostname:
            continue
        try:
            async with http.stream("GET", url, headers={"Accept": "*/*"}) as response:
                if response.status_code != 200:
                    continue
                chunks: list[bytes] = []
                size = 0
                async for chunk in response.aiter_bytes():
                    chunks.append(chunk)
                    size += len(chunk)
                    if size >= MAX_BUNDLE_BYTES:
                        break
                texts.append(b"".join(chunks).decode("utf-8", errors="replace"))
        except httpx.HTTPError:
            continue
    return texts


async def accept_drift(redis: Redis, hostnames: Iterable[str] | None = None) -> list[str]:
    """Aanvaardt de huidige pagina als nieuwe basis (na het thema aangepast te hebben, of als
    de melding vals was). None: alle hosts met een gebroken thema. Geeft de hosts terug."""
    checks, _ = await check_results(redis)
    if hostnames is None:
        names = [n for n, r in checks.items() if (r.get("drift") or {}).get("status") == "broken"]
    else:
        names = list(dict.fromkeys(hostnames))
    if not names:
        return []
    raw_last = await _r(redis.hmget(DRIFT_LAST_KEY, names))
    pipe = redis.pipeline(transaction=True)
    accepted: list[str] = []
    for name, value in zip(names, raw_last, strict=True):
        if value is None:
            continue
        pipe.hset(DRIFT_BASELINE_KEY, name, value)
        result = checks.get(name)
        if result and result.get("drift"):
            result["drift"].update(
                status="same",
                missing=[],
                baseline_fingerprint=result["drift"].get("fingerprint"),
                baseline_generator=result["drift"].get("generator"),
                baseline_version=result["drift"].get("version"),
            )
            pipe.hset(CHECK_KEY, name, json.dumps(result))
        accepted.append(name)
    if accepted:
        await pipe.execute()
        await record_history(redis, [(name, {"status": "accepted"}) for name in accepted])
    return accepted


def drift_changes(
    previous: dict[str, dict[str, Any]], results: list[tuple[str, dict[str, Any]]]
) -> list[tuple[str, dict[str, Any]]]:
    """Hosts waarvan de drift nu iets te melden heeft dat er vorige keer niet was."""
    changes = []
    for name, result in results:
        drift = result.get("drift") or {}
        status = drift.get("status")
        if status not in ("broken", "updated"):
            continue
        before = (previous.get(name) or {}).get("drift") or {}
        already = before.get("status") == "broken" and set(drift.get("missing", [])) <= set(
            before.get("missing", [])
        )
        if status == "broken" and already:
            continue  # al gemeld
        changes.append((name, drift))
    return changes


async def _installation_language(
    sessionmaker: async_sessionmaker[AsyncSession], settings: Settings
) -> str:
    """De standaardtaal van de installatie, voor de webhook (zoals de ntfy-meldingen)."""
    if not settings.host_check_webhook_url:
        return locales.SOURCE_LANGUAGE
    try:
        async with sessionmaker() as session:
            return (await taal.default_language(session, settings))[0]
    except Exception:  # de taal mag de controle nooit laten vallen
        return locales.SOURCE_LANGUAGE


async def notify(
    settings: Settings,
    previous: dict[str, dict[str, Any]],
    results: list[tuple[str, dict[str, Any]]],
    *,
    http: httpx.AsyncClient | None = None,
    language: str = locales.SOURCE_LANGUAGE,
) -> int:
    """POST naar HOST_CHECK_WEBHOOK_URL bij nieuwe meldingen; geeft het aantal terug.

    De body werkt met de meeste ontvangers: `text` (Slack, Mattermost, Gotify via `message`),
    `content` (Discord), `message`/`title` (Gotify), en de lijst per host voor eigen scripts.
    """
    url = settings.host_check_webhook_url
    changes = drift_changes(previous, results)
    for name, drift in changes:
        log.warning(
            "theme_drift",
            hostname=name,
            status=drift.get("status"),
            missing=drift.get("missing", []),
        )
    if not url or not changes:
        return len(changes)
    lines = [
        locales.translate(theme_drift.summary_text(name, drift), language, "meldingen") or ""
        for name, drift in changes
    ]
    text = "cssthema: " + ("\n".join(lines) if len(lines) > 1 else lines[0])
    body = {
        "title": locales.translate("cssthema: thema-controle", language, "meldingen"),
        "text": text,
        "content": text[:1900],
        "message": text,
        "hosts": [{"hostname": name, **drift} for name, drift in changes],
    }
    try:
        if http is not None:
            await http.post(url, json=body, timeout=WEBHOOK_TIMEOUT_S)
        else:
            async with httpx.AsyncClient(timeout=WEBHOOK_TIMEOUT_S) as client:
                await client.post(url, json=body)
    except httpx.HTTPError as exc:
        log.warning("theme_drift_webhook_failed", error=repr(exc))
    return len(changes)


async def notify_ntfy(
    sessionmaker: async_sessionmaker[AsyncSession],
    settings: Settings,
    results: list[tuple[str, dict[str, Any]]],
    *,
    partial: bool,
) -> int:
    """Plugin ntfy: een thema dat breekt (high), en "opgelost" als het weer past."""
    broken: dict[str, ntfy.Problem] = {}
    for name, result in results:
        drift = result.get("drift") or {}
        if drift.get("status") == "broken":
            broken.update(ntfy.theme_broken(name, drift.get("missing", [])))
    if partial:
        fixed = [f"thema:{name}" for name, _ in results if f"thema:{name}" not in broken]
        return await ntfy.report(sessionmaker, settings, problems=broken, resolved=fixed)
    return await ntfy.report(sessionmaker, settings, problems=broken, prefix="thema:")


async def run_check_if_due(
    sessionmaker: async_sessionmaker[AsyncSession], redis: Redis, settings: Settings
) -> int:
    """Voor de cron van de worker: controleert alleen als HOST_CHECK_INTERVAL_MINUTES voorbij is
    sinds de vorige controle (0 = alleen met de knop)."""
    interval = settings.host_check_interval_minutes
    if interval <= 0:
        return 0
    _, meta = await check_results(redis)
    finished = meta.get("finished_at")
    if finished:
        try:
            age = datetime.now(UTC) - datetime.fromisoformat(finished)
        except ValueError:
            age = None
        if age is not None and age.total_seconds() < interval * 60 - 60:
            return 0
    return await run_check(sessionmaker, redis, settings)


async def record_history(redis: Redis, events: list[tuple[str, dict[str, Any]]]) -> None:
    """Zet meldingen (`broken`, `updated`, `accepted`) vooraan in de geschiedenis."""
    if not events:
        return
    at = datetime.now(UTC).isoformat()
    entries = [
        json.dumps(
            {
                "hostname": name,
                "status": drift.get("status"),
                "missing": list(drift.get("missing", []))[: theme_drift.MAX_REPORTED],
                "generator": drift.get("generator"),
                "version": drift.get("version"),
                "baseline_version": drift.get("baseline_version"),
                "at": at,
            }
        )
        for name, drift in events
    ]
    try:
        pipe = redis.pipeline(transaction=True)
        pipe.lpush(DRIFT_HISTORY_KEY, *reversed(entries))
        pipe.ltrim(DRIFT_HISTORY_KEY, 0, DRIFT_HISTORY_MAX - 1)
        await pipe.execute()
    except Exception as exc:
        log.warning("theme_drift_history_failed", error=repr(exc))


async def history(redis: Redis, limit: int = 50) -> list[dict[str, Any]]:
    try:
        raw = await _r(redis.lrange(DRIFT_HISTORY_KEY, 0, max(limit, 1) - 1))
    except Exception as exc:
        log.warning("theme_drift_history_read_failed", error=repr(exc))
        return []
    out = []
    for value in raw:
        try:
            out.append(json.loads(value))
        except ValueError:
            continue
    return out
