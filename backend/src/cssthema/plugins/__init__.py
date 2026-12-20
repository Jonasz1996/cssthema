"""Plugins: optionele onderdelen van cssthema die je in Beheer > Plugins aan- of uitzet.

Een plugin is een stuk functionaliteit bovenop de kern (thema's, hosts, scripts, aanmelden):
de huisstijl, de NPM-koppeling, de hostcontrole, AI-voorstellen, de ClusterForge-koppeling,
de importer, paletten en lokale bestanden, en sinds 6/12 elke nieuwe functie (versiedetectie,
stapelcontrole, contrastcheck, "NIET getest"-markering): nieuwe functies zijn altijd een plugin.
Elke plugin noemt de API-routes (operation-id's) en worker-jobs die bij hem horen.
Staat een plugin uit, dan antwoorden zijn routes 404 (`plugin_uit`), slaat de worker zijn jobs
over, slaat de kern de stappen van de plugin over (`enabled`) en verbergt het dashboard zijn
knoppen.

Bron van de toestand, in deze volgorde:

1. **Omgeving**: `PLUGINS_UIT=ai,npm` zet die plugins vast uit (alleen-lezen in het scherm).
2. **Database**: wat een admin in Beheer > Plugins uitzette (tabel `settings`, sleutel
   `plugins`, `{"uit": [...]}`).

Alles staat standaard aan, zodat een update niets wegneemt.
"""

import time
import uuid
from dataclasses import dataclass, field
from typing import Any

import structlog
from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from cssthema.api.errors import ProblemError
from cssthema.config import Settings
from cssthema.db.models import AuditLog, Setting

log = structlog.get_logger(__name__)

KEY = "plugins"
CACHE_SECONDS = 5.0


@dataclass(frozen=True)
class Plugin:
    key: str
    title: str
    description: str
    operations: frozenset[str] = field(default_factory=frozenset)
    jobs: frozenset[str] = field(default_factory=frozenset)
    # Nog niet stabiel: Beheer > Plugins toont het label "Experimental".
    experimental: bool = False


PLUGINS: tuple[Plugin, ...] = (
    Plugin(
        "huisstijl",
        "Huisstijl",
        "Eén huisstijl op alle hosts in één klik, het themapakket voor Authentik en de e-mails.",
        frozenset(
            {
                "hosts_huisstijl",
                "hosts_huisstijl_emails",
                "hosts_huisstijl_package",
                "hosts_huisstijl_updates",
                "hosts_huisstijl_updates_apply",
            }
        ),
    ),
    Plugin(
        "npm",
        "Nginx Proxy Manager",
        "Proxy hosts uit NPM lezen en het vaste Advanced-blok per app maken.",
        frozenset({"hosts_npm_config", "hosts_npm_overview", "hosts_npm_fetch"}),
    ),
    Plugin(
        "hostcontrole",
        "Hostcontrole en thema-drift",
        "Elke host op de achtergrond controleren en melden als een app-update het thema breekt.",
        frozenset({"hosts_check", "hosts_drift", "hosts_drift_accept"}),
        frozenset({"check_hosts"}),
    ),
    Plugin(
        "ai",
        "AI-voorstellen",
        "Een CSS-voorstel van Claude voor de app op een snapshot (vraagt ANTHROPIC_API_KEY).",
        frozenset({"themes_ai_proposal"}),
    ),
    Plugin(
        "clusterforge",
        "ClusterForge-koppeling",
        "ClusterForge-agents leveren de pagina's van hun app aan (API-key met snapshots:push).",
        frozenset({"agent_snapshots_push", "services_agent_cleanup"}),
    ),
    Plugin(
        "importer",
        "Importer",
        "Pagina's binnenhalen: capture-zips, opgeslagen webpagina's, een URL, opnieuw ophalen.",
        frozenset({"captures_import", "pages_upload", "pages_import_url", "snapshots_refetch"}),
    ),
    Plugin(
        "paletten",
        "Paletten",
        "Kleurpaletten bewaren en als tokens in thema's gebruiken.",
        frozenset(
            {
                "palettes_list",
                "palettes_create",
                "palettes_get",
                "palettes_update",
                "palettes_delete",
            }
        ),
    ),
    Plugin(
        "lokale-bestanden",
        "Lokale CSS-bestanden",
        "Thema's importeren uit de map met CSS-bestanden op de server.",
        frozenset({"themes_list_local_files", "themes_import_local_files"}),
    ),
    Plugin(
        "versiedetectie",
        "Nieuwe app-versie",
        "Merkt een nieuwe app-versie in de agent-snapshots op, toont de nieuwe regels die het "
        "thema nog niet dekt en zet een automatisch voorstel in de draft (nooit gepubliceerd).",
        frozenset({"snapshots_version_proposal"}),
        experimental=True,
    ),
    Plugin(
        "stapelcontrole",
        "Stapelcontrole",
        "Waarschuwt op Hosts voor scanlijnen, een tweede overlay of twee basisthema's in de "
        "themastapel van een host.",
    ),
    Plugin(
        "contrastcheck",
        "Contrastcheck",
        "Meet in de editor-preview welke tekst onder 4,5:1 contrast zit (WCAG AA), met de "
        "stapel van de host en de draft.",
        experimental=True,
    ),
    Plugin(
        "ntfy",
        "Meldingen (ntfy)",
        "Meldt een mislukte back-up, een fout in de worker of api en een thema dat breekt na "
        "een app-update op ntfy (topic cssthema), met een melding als het weer in orde is.",
        frozenset({"ntfy_settings_get", "ntfy_settings_update", "ntfy_test"}),
    ),
    Plugin(
        "updates",
        "Over & updates",
        "Versie en commit, nieuwe releases op GitHub met hun release-notes, de links naar de "
        "documentatie en 'Buy me a coffee', en de zelfupdate (met back-up en automatisch "
        "terugzetten) voor installaties zonder ClusterForge, en het crashlog om een bug te melden.",
        frozenset(
            {
                "over_get",
                "over_releases",
                "over_settings_update",
                "over_update_status",
                "over_crashlog",
                "over_crashlog_update",
                "over_crashlog_clear",
                "over_crashlog_export",
                "over_update_start",
            }
        ),
    ),
    Plugin(
        "themaset",
        "Gedeelde themaset",
        "ct-tokens en ct-thema's (auto, donker, licht, hoog contrast, nachtwolk, terminal en de "
        "paletten) voor al je eigen apps op /ct/, met per host het standaardthema, een vast "
        "thema, de adapter en extra CSS/JS, en het NPM-blok dat ze via /_ct/ invoegt.",
        frozenset(
            {
                "themaset_get",
                "themaset_settings_update",
                "themaset_host_put",
                "themaset_host_delete",
                "themaset_host_npm",
            }
        ),
        experimental=True,
    ),
    Plugin(
        "ongetest",
        "Markering 'NIET getest'",
        "Toont thema's waarvan de kop 'NIET getest' zegt als label en op het dashboard.",
    ),
)

BY_KEY = {plugin.key: plugin for plugin in PLUGINS}
BY_OPERATION = {op: plugin.key for plugin in PLUGINS for op in plugin.operations}
BY_JOB = {job: plugin.key for plugin in PLUGINS for job in plugin.jobs}


class UnknownPluginError(KeyError):
    pass


def forced_off(settings: Settings) -> set[str]:
    """Plugins die de omgeving vast uitzet (`PLUGINS_UIT`)."""
    return {key for key in settings.plugins_uit if key in BY_KEY}


async def _stored_off(session: AsyncSession) -> set[str]:
    row = await session.get(Setting, KEY, populate_existing=True)
    raw = (row.value or {}).get("uit", []) if row else []
    return {str(key) for key in raw if str(key) in BY_KEY} if isinstance(raw, list) else set()


_cache: dict[int, tuple[float, frozenset[str]]] = {}


def forget() -> None:
    _cache.clear()


async def disabled(session: AsyncSession, settings: Settings) -> frozenset[str]:
    """De plugins die nu uit staan. Kan de databank niet gelezen worden: alleen de env telt."""
    cached = _cache.get(id(settings))
    if cached and cached[0] > time.monotonic():
        return cached[1]
    try:
        result = frozenset(forced_off(settings) | await _stored_off(session))
    except Exception as exc:
        log.warning("plugins_load_failed", error=str(exc))
        return frozenset(forced_off(settings))
    _cache[id(settings)] = (time.monotonic() + CACHE_SECONDS, result)
    return result


async def enabled(session: AsyncSession, settings: Settings, key: str) -> bool:
    """Staat deze plugin aan? Voor kerncode die een plugin-stap overslaat als hij uit staat."""
    return key not in await disabled(session, settings)


async def job_allowed(
    sessionmaker: async_sessionmaker[AsyncSession], settings: Settings, job: str
) -> bool:
    """Mag de worker deze job draaien (staat zijn plugin aan)?"""
    key = BY_JOB.get(job)
    if key is None:
        return True
    async with sessionmaker() as session:
        return key not in await disabled(session, settings)


async def require_enabled(request: Request) -> None:
    """Dependency op de API: een route van een plugin die uit staat, antwoordt 404."""
    route = request.scope.get("route")
    key = BY_OPERATION.get(getattr(route, "operation_id", None) or "")
    if key is None:
        return
    settings: Settings = request.app.state.settings
    async with request.app.state.sessionmaker() as session:
        off = await disabled(session, settings)
    if key in off:
        plugin = BY_KEY[key]
        raise ProblemError(
            404,
            "plugin_uit",
            "Plugin staat uit",
            detail=f"De plugin '{plugin.title}' staat uit. Een admin zet hem aan in "
            "Beheer > Plugins.",
        )


async def set_enabled(
    session: AsyncSession,
    settings: Settings,
    key: str,
    enabled: bool,
    *,
    actor: uuid.UUID,
    ip: str | None,
) -> None:
    if key not in BY_KEY:
        raise UnknownPluginError(key)
    row = await session.get(Setting, KEY)
    off = await _stored_off(session)
    before = key not in off
    if enabled:
        off.discard(key)
    else:
        off.add(key)
    value: dict[str, Any] = {"uit": sorted(off)}
    if row is None:
        session.add(Setting(key=KEY, value=value, updated_by=actor))
    else:
        row.value = value
        row.updated_by = actor
    if before != enabled:
        session.add(
            AuditLog(
                actor_user_id=actor,
                action="settings.plugin_updated",
                entity_type="setting",
                ip=ip,
                changes={"plugin": key, "enabled": [before, enabled]},
            )
        )
    await session.commit()
    forget()
