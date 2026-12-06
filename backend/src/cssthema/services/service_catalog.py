"""Diensten en hun snapshots lezen (D1/D2): lijst, document voor de preview, afbeeldingen."""

import hashlib
import json
import re
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy import delete, select
from starlette.concurrency import run_in_threadpool

from cssthema import plugins
from cssthema.db.models import Asset, DomSnapshot, Service, Theme
from cssthema.db.models.enums import SnapshotOrigin
from cssthema.domain import dom_analysis, fingerprints, version_analysis
from cssthema.domain.css.diff import unified_diff
from cssthema.schemas import captures as schemas
from cssthema.services import audit, storage
from cssthema.services.context import ServiceContext, utcnow
from cssthema.services.errors import NotFoundError
from cssthema.services.page_upload import AGENT_FIELDS, VERSION_CHANGE_KEY

# Te groot voor de preview wordt het nooit (vastleggen.py kapt af), maar begrens toch.
MAX_DOCUMENT_BYTES = 16 * 1024 * 1024
IMAGE_TYPES = ("image/jpeg", "image/png", "image/webp")


def _hostname(base_url: str) -> str:
    return urlsplit(base_url).hostname or base_url


def asset_url(asset_id: str) -> str:
    return f"/api/v1/assets/{asset_id}"


def _moment(value: Any) -> datetime | None:
    return datetime.fromisoformat(value) if isinstance(value, str) else None


def _summary(snapshot: DomSnapshot) -> schemas.SnapshotSummary:
    info: dict[str, Any] = snapshot.capture_info or {}
    # Een mislukte opname behield de vorige snapshot: `behouden` heeft de tijd van het document.
    kept = info.get("behouden")
    return schemas.SnapshotSummary(
        id=snapshot.id,
        page=str(info.get("pagina") or snapshot.page_kind),
        page_kind=str(snapshot.page_kind),
        title=snapshot.title,
        url=snapshot.url,
        status=info.get("status"),
        has_document=snapshot.document_asset_id is not None,
        frameworks=[str(f) for f in snapshot.framework_hints],
        app=info.get("app") if isinstance(info.get("app"), str) else None,
        class_count=snapshot.class_count,
        has_shadow_dom=snapshot.has_shadow_dom,
        theme_links=[str(link) for link in info.get("thema_links") or []],
        csp_errors=int(info.get("csp_fouten") or 0),
        screenshots={k: asset_url(v) for k, v in (info.get("screenshots") or {}).items()},
        captured_at=_moment(info.get("vastgelegd")),
        document_captured_at=_moment(kept.get("vastgelegd")) if isinstance(kept, dict) else None,
        imported_at=snapshot.created_at,
        refetchable=snapshot.origin == SnapshotOrigin.URL_IMPORT and bool(info.get("url")),
        agent=_agent(info),
        version_change=_version_change(info),
    )


def _version_change(info: dict[str, Any]) -> schemas.VersionChange | None:
    change = info.get(VERSION_CHANGE_KEY)
    if not isinstance(change, dict) or not change.get("van") or not change.get("naar"):
        return None
    return schemas.VersionChange(
        from_version=str(change["van"]),
        to_version=str(change["naar"]),
        changed_at=_moment(change.get("op")),
    )


def _agent(info: dict[str, Any]) -> schemas.AgentSource | None:
    agent = info.get("agent")
    if not isinstance(agent, dict) or info.get("bron") != "clusterforge":
        return None
    text = {k: str(agent[k]) if agent.get(k) else None for k in AGENT_FIELDS}
    return schemas.AgentSource(
        system="clusterforge",
        app=text["app"],
        app_version=text["app_versie"],
        node=text["node"],
        cluster=text["cluster"],
        path=text["pad"],
        checked_at=_moment(agent.get("gecontroleerd")),
        changed_at=_moment(agent.get("gewijzigd")),
    )


async def list_services(ctx: ServiceContext) -> list[schemas.ServiceSummary]:
    services: Sequence[Service] = (
        await ctx.session.scalars(
            select(Service).where(Service.deleted_at.is_(None)).order_by(Service.base_url)
        )
    ).all()
    # Nieuwste eerst. Pagina's uit dezelfde import hebben dezelfde `created_at`: dan de
    # laatst vastgelegde, dan `start`, dan het id, zodat de volgorde (en de standaardpreview
    # in de editor) vast ligt.
    snapshots = (
        await ctx.session.scalars(
            select(DomSnapshot)
            .where(DomSnapshot.service_id.in_([s.id for s in services]))
            .order_by(
                DomSnapshot.created_at.desc(),
                DomSnapshot.capture_info["vastgelegd"].astext.desc().nulls_last(),
                (DomSnapshot.capture_info["pagina"].astext == "start").desc().nulls_last(),
                DomSnapshot.id,
            )
        )
    ).all()
    by_service: dict[uuid.UUID, list[schemas.SnapshotSummary]] = {}
    for snapshot in snapshots:
        by_service.setdefault(snapshot.service_id, []).append(_summary(snapshot))
    themes = (
        await ctx.session.execute(
            select(Theme.service_id, Theme.id, Theme.slug, Theme.name)
            .where(Theme.deleted_at.is_(None))
            .order_by(Theme.name, Theme.id)
        )
    ).all()
    known = {s.id for s in services}
    themes_of: dict[uuid.UUID, list[schemas.ServiceTheme]] = {}
    for service_id, theme_id, slug, name in themes:
        if service_id is None:
            # R17-1: zoals de frontend (serviceOfTheme): `alg-npm` of `npm` → `npm.<domein>`.
            match = _service_by_name(slug, services)
            if match is not None:
                themes_of.setdefault(match.id, []).append(
                    schemas.ServiceTheme(id=theme_id, slug=slug, name=name, by_name=True)
                )
        elif service_id in known:
            themes_of.setdefault(service_id, []).append(
                schemas.ServiceTheme(id=theme_id, slug=slug, name=name, by_name=False)
            )
    return [
        schemas.ServiceSummary(
            id=s.id,
            slug=s.slug,
            name=s.name,
            hostname=_hostname(s.base_url),
            base_url=s.base_url,
            snapshots=by_service.get(s.id, []),
            themes=themes_of.get(s.id, []),
        )
        for s in services
    ]


def _service_by_name(slug: str, services: Sequence[Service]) -> Service | None:
    """De dienst die bij een niet-gekoppeld thema hoort, op naam (zelfde regel als de frontend)."""
    name = slug.lower().removeprefix("alg-")
    if not name:
        return None
    for service in services:
        if _hostname(service.base_url).lower().startswith(f"{name}."):
            return service
    for service in services:
        if service.slug.lower().startswith(name):
            return service
    return None


def _changed_at(snapshot: schemas.SnapshotSummary) -> datetime:
    """Wanneer de pagina veranderde: volgens ClusterForge, anders de opname of import."""
    if snapshot.agent is not None and snapshot.agent.changed_at is not None:
        return snapshot.agent.changed_at
    return snapshot.captured_at or snapshot.imported_at


def filter_services(
    services: list[schemas.ServiceSummary],
    *,
    source: str | None = None,
    changed_since: datetime | None = None,
    node: str | None = None,
) -> list[schemas.ServiceSummary]:
    """Diensten met een pagina van `source` (alleen `clusterforge`), van een agent op `node`
    (hoofdletters tellen niet) en/of die na `changed_since` veranderde; zonder tijdzone
    geldt UTC."""
    if changed_since is not None and changed_since.tzinfo is None:
        changed_since = changed_since.replace(tzinfo=UTC)
    out = []
    for service in services:
        pages = service.snapshots
        if source == "clusterforge":
            pages = [p for p in pages if p.agent is not None]
        if node:
            wanted = node.strip().lower()
            pages = [p for p in pages if p.agent and (p.agent.node or "").lower() == wanted]
        if changed_since is not None:
            pages = [p for p in pages if _changed_at(p) > changed_since]
        if (source is None and changed_since is None and not node) or pages:
            out.append(service)
    return out


async def delete_service(ctx: ServiceContext, service_id: uuid.UUID) -> None:
    """Dienst weg uit de lijst, zijn snapshots echt weg, en daarmee hun assets in storage.

    De dienst zelf blijft als verwijderde rij (audit, thema's die ernaar verwezen); een nieuwe
    import van dezelfde host maakt een nieuwe dienst.
    """
    service = await ctx.session.get(Service, service_id)
    if service is None or service.deleted_at is not None:
        raise NotFoundError("Dienst niet gevonden")
    await storage.lock(ctx.session)
    service.deleted_at = utcnow()
    await ctx.session.execute(delete(DomSnapshot).where(DomSnapshot.service_id == service.id))
    removed = await storage.delete_unreferenced(ctx.session)
    audit.record(
        ctx,
        "service.delete",
        entity_type="service",
        entity_id=service.id,
        changes={"base_url": service.base_url},
    )
    await ctx.session.commit()
    await storage.remove_files(ctx.session, ctx.settings.storage_dir, removed)


async def cleanup_agent_snapshots(ctx: ServiceContext, days: int) -> schemas.AgentCleanupResult:
    """Agent-snapshots die ClusterForge `days` dagen niet meer controleerde, weg.

    Een `<pagina>-vorige` gaat mee met zijn pagina, nooit los. Een dienst waar daarna niets
    meer in zit, verdwijnt ook (zoals `delete_service`).
    """
    cutoff = utcnow() - timedelta(days=days)
    rows = (
        await ctx.session.execute(
            select(DomSnapshot.id, DomSnapshot.service_id, DomSnapshot.capture_info)
            .join(Service, Service.id == DomSnapshot.service_id)
            .where(Service.deleted_at.is_(None))
        )
    ).all()
    stale: set[tuple[uuid.UUID, str]] = set()
    for _id, service_id, info in rows:
        info = info or {}
        agent = _agent(info)
        if agent and not info.get("vorige_van") and agent.checked_at and agent.checked_at < cutoff:
            stale.add((service_id, str(info.get("pagina") or "")))
    doomed = [
        snapshot_id
        for snapshot_id, service_id, info in rows
        if (service_id, str((info or {}).get("vorige_van") or (info or {}).get("pagina") or ""))
        in stale
        and (_agent(info or {}) is not None)
    ]
    if not doomed:
        return schemas.AgentCleanupResult(snapshots=0, services=0)
    await storage.lock(ctx.session)
    touched = {service_id for service_id, _ in stale}
    await ctx.session.execute(delete(DomSnapshot).where(DomSnapshot.id.in_(doomed)))
    left = set(
        (
            await ctx.session.scalars(
                select(DomSnapshot.service_id).where(DomSnapshot.service_id.in_(touched))
            )
        ).all()
    )
    emptied = [
        service
        for service in (
            await ctx.session.scalars(select(Service).where(Service.id.in_(touched - left)))
        ).all()
    ]
    now = utcnow()
    for service in emptied:
        service.deleted_at = now
    removed = await storage.delete_unreferenced(ctx.session)
    audit.record(
        ctx,
        "service.agent_cleanup",
        entity_type="service",
        entity_id=None,
        changes={"days": days, "snapshots": len(doomed), "services": len(emptied)},
    )
    await ctx.session.commit()
    await storage.remove_files(ctx.session, ctx.settings.storage_dir, removed)
    return schemas.AgentCleanupResult(snapshots=len(doomed), services=len(emptied))


async def snapshot_document(
    ctx: ServiceContext, snapshot_id: uuid.UUID
) -> schemas.SnapshotDocument:
    snapshot = await ctx.session.get(DomSnapshot, snapshot_id)
    service = await ctx.session.get(Service, snapshot.service_id) if snapshot else None
    if (
        snapshot is None
        or service is None
        or service.deleted_at is not None
        or snapshot.document_asset_id is None
    ):
        raise NotFoundError("Snapshot niet gevonden")
    ids = [snapshot.document_asset_id] + [
        uuid.UUID(str(sheet["asset_id"])) for sheet in snapshot.stylesheets if "asset_id" in sheet
    ]
    assets = {a.id: a for a in await ctx.session.scalars(select(Asset).where(Asset.id.in_(ids)))}
    directory = ctx.settings.storage_dir

    def load() -> tuple[str | None, list[str]]:
        document = assets.get(ids[0])
        raw = storage.read(directory, document) if document else None
        if raw is None or len(raw) > MAX_DOCUMENT_BYTES:
            return None, []
        sheets = []
        for asset_id in ids[1:]:
            asset = assets.get(asset_id)
            data = storage.read(directory, asset) if asset else None
            if data is not None:
                sheets.append(data.decode("utf-8", errors="replace"))
        return raw.decode("utf-8", errors="replace"), sheets

    html, sheets = await run_in_threadpool(load)
    if html is None:
        raise NotFoundError("Snapshot niet gevonden", detail="Het bestand ontbreekt in storage.")
    return schemas.SnapshotDocument(
        id=snapshot.id,
        service_id=service.id,
        hostname=_hostname(service.base_url),
        title=snapshot.title,
        url=snapshot.url,
        html=html,
        stylesheets=sheets,
    )


async def image(ctx: ServiceContext, asset_id: uuid.UUID) -> tuple[bytes, str]:
    asset = await ctx.session.get(Asset, asset_id)
    if asset is None or asset.content_type not in IMAGE_TYPES:
        raise NotFoundError("Afbeelding niet gevonden")
    data = await run_in_threadpool(storage.read, ctx.settings.storage_dir, asset)
    if data is None:
        raise NotFoundError("Afbeelding niet gevonden")
    return data, asset.content_type


async def snapshot_analysis(
    ctx: ServiceContext, snapshot_id: uuid.UUID
) -> schemas.SnapshotAnalysis:
    """DOM-analyse van een snapshot (classes, id's, variabelen, componenten, structuur).

    Altijd uit het document zelf berekend, zodat ook snapshots van vóór de analyse er een
    hebben; dezelfde analyse staat bij de import in `snapshot_selectors`.
    """
    document = await snapshot_document(ctx, snapshot_id)
    analysis = await run_in_threadpool(dom_analysis.analyse, document.html, document.stylesheets)
    found = fingerprints.detect(document.html, document.url, analysis)
    return schemas.SnapshotAnalysis(
        id=document.id,
        hostname=document.hostname,
        app=schemas.AppDetection(**found.as_dict()) if found else None,
        frameworks=analysis.frameworks,
        class_count=len(analysis.classes),
        id_count=len(analysis.ids),
        variable_count=len(analysis.variables),
        classes=[
            schemas.AnalysisItem(name=n, count=c) for n, c in analysis.classes.most_common(60)
        ],
        ids=[schemas.AnalysisItem(name=n, count=c) for n, c in analysis.ids.most_common(30)],
        variables=[schemas.AnalysisItem(name=n, count=1) for n in list(analysis.variables)[:60]],
        components=[schemas.AnalysisComponent(**c) for c in analysis.components],
        structure=analysis.structure,
    )


MAX_CHANGES_CHARS = 200_000
_RULE_END_RE = re.compile(r"([{};])\s*")


def _css_lines(sheets: list[str]) -> str:
    """De CSS met één declaratie of regel per lijn, zodat het verschil leesbaar is."""
    out = []
    for index, css in enumerate(sheets, start=1):
        out.append(f"/* stylesheet {index} */")
        out.append(_RULE_END_RE.sub(lambda m: m.group(1) + "\n", css).strip())
    return "\n".join(out)


_HTML_CLASS_RE = re.compile(r"""\sclass\s*=\s*(?:"([^"]*)"|'([^']*)')""", re.I)
MAX_CLASS_CHANGES = 200


def _html_classes(html: str) -> set[str]:
    """Alle klassenamen in de HTML (zoals de app ze gebruikt)."""
    return {
        name
        for match in _HTML_CLASS_RE.finditer(html)
        for name in (match.group(1) or match.group(2) or "").split()
        if len(name) <= 100
    }


# Verandert de vorm van het antwoord, dan dit getal ophogen (de ETag hangt ervan af).
CHANGES_FORMAT = 3


def _agent_version(item: DomSnapshot) -> str | None:
    agent = (item.capture_info or {}).get("agent")
    return str(agent.get("app_versie") or "") or None if isinstance(agent, dict) else None


def _content_key(item: DomSnapshot) -> list[str]:
    """Wat de inhoud van een snapshot bepaalt: de assets zijn per inhoud uniek (sha256)."""
    return [str(item.document_asset_id)] + [
        str(sheet.get("asset_id")) for sheet in item.stylesheets if isinstance(sheet, dict)
    ]


async def snapshot_changes_tag(ctx: ServiceContext, snapshot_id: uuid.UUID) -> str | None:
    """Goedkope ETag voor `snapshot_changes`, zonder bestanden te lezen of te diffen."""
    pair = await _changes_pair(ctx, snapshot_id)
    if pair is None:
        return None
    snapshot, previous, _ = pair
    themes = await _service_themes(ctx, snapshot.service_id)
    key = json.dumps(
        [
            CHANGES_FORMAT,
            [[str(t.id), str(t.draft_updated_at)] for t in themes],
            str(snapshot.id),
            str(previous.id),
            _content_key(snapshot),
            _content_key(previous),
            _agent_version(snapshot),
            _agent_version(previous),
        ]
    )
    return f'"changes-{hashlib.sha256(key.encode()).hexdigest()[:32]}"'


async def _changes_pair(
    ctx: ServiceContext, snapshot_id: uuid.UUID
) -> tuple[DomSnapshot, DomSnapshot, str] | None:
    """De snapshot, zijn `<pagina>-vorige` en de paginanaam; `None` als er geen vorige is."""
    snapshot = await ctx.session.get(DomSnapshot, snapshot_id)
    page = str((snapshot.capture_info or {}).get("pagina") or "") if snapshot else ""
    previous = (
        await ctx.session.scalar(
            select(DomSnapshot)
            .where(
                DomSnapshot.service_id == snapshot.service_id,
                DomSnapshot.capture_info["vorige_van"].astext == page,
            )
            .order_by(DomSnapshot.created_at.desc())
            .limit(1)
        )
        if snapshot is not None and page
        else None
    )
    if snapshot is None or previous is None:
        return None
    return snapshot, previous, page


async def snapshot_changes(ctx: ServiceContext, snapshot_id: uuid.UUID) -> schemas.SnapshotChanges:
    """Het CSS-verschil tussen `<pagina>-vorige` en `<pagina>` (zie page_upload._keep_previous)."""
    pair = await _changes_pair(ctx, snapshot_id)
    if pair is None:
        raise NotFoundError(
            "Geen vorige versie",
            detail="Er is (nog) geen vorige versie van deze pagina om mee te vergelijken.",
        )
    snapshot, previous, page = pair
    old = await snapshot_document(ctx, previous.id)
    new = await snapshot_document(ctx, snapshot.id)
    result = unified_diff(
        _css_lines(old.stylesheets),
        _css_lines(new.stylesheets),
        from_label=f"{page}-vorige",
        to_label=page,
    )
    unified, truncated = result.unified, len(result.unified) > MAX_CHANGES_CHARS
    if truncated:
        unified = unified[:MAX_CHANGES_CHARS].rsplit("\n", 1)[0] + "\n"

    old_classes, new_classes = _html_classes(old.html), _html_classes(new.html)
    # V2 hoort bij de plugin versiedetectie: staat die uit, dan alleen het CSS-verschil.
    on = await plugins.enabled(ctx.session, ctx.settings, "versiedetectie")
    themes = await _service_themes(ctx, snapshot.service_id) if on else []
    found = await run_in_threadpool(
        version_analysis.analyse,
        # Het automatische blok (V3) telt niet mee: die regels blijven "nieuw" tot iemand ze
        # met de hand overneemt, zodat de melding (V5) zegt wat er in het voorstel staat.
        "\n".join(version_analysis.merge_block(t.draft_css, "") for t in themes),
        old.stylesheets,
        new.stylesheets,
        old_classes,
        new_classes,
    )

    return schemas.SnapshotChanges(
        snapshot_id=snapshot.id,
        previous_id=previous.id,
        previous_version=_agent_version(previous),
        version=_agent_version(snapshot),
        unified=unified,
        added=result.added,
        removed=result.removed,
        truncated=truncated,
        classes_added=sorted(new_classes - old_classes)[:MAX_CLASS_CHANGES],
        classes_removed=sorted(old_classes - new_classes)[:MAX_CLASS_CHANGES],
        themes=[t.slug for t in themes],
        theme_missing=found.theme_missing if themes else [],
        uncovered=[
            schemas.UncoveredRule(
                selector=r.selector, property=r.property, value=r.value, kind=r.kind
            )
            for r in found.uncovered
        ]
        if themes
        else [],
    )


async def version_proposal(ctx: ServiceContext, snapshot_id: uuid.UUID) -> schemas.VersionProposal:
    """V3: per thema van de dienst een automatisch blok in de draft voor de nieuwe lichte regels.

    Alleen de draft verandert; publiceren blijft een eigen stap (of V3b: automatisch publiceren).
    Een vorig automatisch blok wordt vervangen, zodat opnieuw draaien niets verdubbelt.
    """
    pair = await _changes_pair(ctx, snapshot_id)
    if pair is None:
        raise NotFoundError(
            "Geen vorige versie",
            detail="Er is (nog) geen vorige versie van deze pagina om mee te vergelijken.",
        )
    snapshot, previous, page = pair
    old = await snapshot_document(ctx, previous.id)
    new = await snapshot_document(ctx, snapshot.id)
    old_classes, new_classes = _html_classes(old.html), _html_classes(new.html)
    agent = (snapshot.capture_info or {}).get("agent")
    app = str(agent.get("app") or "") if isinstance(agent, dict) else ""
    version = _agent_version(snapshot)
    out: list[schemas.VersionProposalTheme] = []
    for theme in await _service_themes(ctx, snapshot.service_id):
        # Zonder het vorige automatische blok: dat dekt de regels al, maar is zelf het voorstel.
        found = await run_in_threadpool(
            version_analysis.analyse,
            version_analysis.merge_block(theme.draft_css, ""),
            old.stylesheets,
            new.stylesheets,
            old_classes,
            new_classes,
        )
        block = version_analysis.proposal_block(app or page, version or "", found.uncovered)
        css = version_analysis.merge_block(theme.draft_css, block)
        changed = css != theme.draft_css
        if changed and len(css.encode()) <= ctx.settings.css_max_bytes:
            theme.draft_css = css
            theme.draft_updated_at = utcnow()
            theme.draft_updated_by = ctx.actor.user_id
            audit.record(
                ctx,
                "theme.version_proposal",
                entity_type="theme",
                entity_id=theme.id,
                changes={
                    "snapshot": str(snapshot.id),
                    "version": version,
                    "rules": len(found.uncovered),
                },
            )
        else:
            changed = False
        out.append(
            schemas.VersionProposalTheme(
                id=theme.id, slug=theme.slug, rules=len(found.uncovered), changed=changed
            )
        )
    await ctx.session.commit()
    return schemas.VersionProposal(snapshot_id=snapshot.id, version=version, themes=out)


async def _service_themes(ctx: ServiceContext, service_id: uuid.UUID) -> list[Theme]:
    """De (niet verwijderde) thema's die aan deze dienst gekoppeld zijn, oudste eerst."""
    rows = await ctx.session.scalars(
        select(Theme)
        .where(Theme.service_id == service_id, Theme.deleted_at.is_(None))
        .order_by(Theme.created_at)
    )
    return list(rows)
