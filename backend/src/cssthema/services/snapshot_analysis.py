"""DOM-analyse van een snapshot opslaan: componenten en hints op de rij, selectors in hun tabel."""

from sqlalchemy import delete, insert
from sqlalchemy.ext.asyncio import AsyncSession

from cssthema.db.models import DomSnapshot, Service, SnapshotSelector
from cssthema.db.models.enums import SelectorKind, ServiceType
from cssthema.domain import dom_analysis, fingerprints
from cssthema.domain.dom_analysis import DomAnalysis


def apply(snapshot: DomSnapshot, analysis: DomAnalysis, *, keep_frameworks: bool = False) -> None:
    """Zet de velden van de analyse op de snapshot (zonder de selectors)."""
    snapshot.components = [*analysis.components, {"structure": analysis.structure}]
    if not keep_frameworks or not snapshot.framework_hints:
        snapshot.framework_hints = analysis.frameworks[:20]
    snapshot.class_count = len(analysis.classes)
    snapshot.id_count = len(analysis.ids)
    snapshot.has_shadow_dom = snapshot.has_shadow_dom or analysis.has_shadow_dom
    if analysis.variables and not snapshot.css_variables:
        snapshot.css_variables = analysis.variables


async def store_selectors(
    session: AsyncSession, snapshot: DomSnapshot, analysis: DomAnalysis
) -> None:
    """Vervangt de selectors van de snapshot (de snapshot moet al een id hebben)."""
    await session.flush()
    await session.execute(
        delete(SnapshotSelector).where(SnapshotSelector.snapshot_id == snapshot.id)
    )
    rows = [
        {"snapshot_id": snapshot.id, "kind": SelectorKind.CLASS, "name": name, "occurrences": n}
        for name, n in analysis.classes.most_common(dom_analysis.MAX_CLASSES)
    ]
    rows += [
        {"snapshot_id": snapshot.id, "kind": SelectorKind.ID, "name": name, "occurrences": n}
        for name, n in analysis.ids.most_common(dom_analysis.MAX_IDS)
    ]
    rows += [
        {
            "snapshot_id": snapshot.id,
            "kind": SelectorKind.CSS_VARIABLE,
            "name": name[:512],
            "occurrences": 1,
        }
        for name in list(analysis.variables)[: dom_analysis.MAX_VARIABLES]
    ]
    rows += [
        {
            "snapshot_id": snapshot.id,
            "kind": SelectorKind.ELEMENT,
            "name": tag[:512],
            "occurrences": n,
        }
        for tag, n in analysis.elements.most_common(200)
    ]
    for row in rows:
        row["in_shadow_dom"] = False
    for start in range(0, len(rows), 1000):
        await session.execute(insert(SnapshotSelector), rows[start : start + 1000])


async def analyse_and_store(
    session: AsyncSession,
    snapshot: DomSnapshot,
    html: str,
    stylesheets: list[str],
    *,
    keep_frameworks: bool = False,
    service: Service | None = None,
) -> DomAnalysis:
    analysis = dom_analysis.analyse(html, stylesheets)
    apply(snapshot, analysis, keep_frameworks=keep_frameworks)
    # Welke app (2.8): op de snapshot, en als type van de dienst als die nog generiek is.
    found = fingerprints.detect(html, snapshot.final_url or snapshot.url or "", analysis)
    info = dict(snapshot.capture_info or {})
    if found:
        info["app"] = found.key
    else:
        info.pop("app", None)
    snapshot.capture_info = info
    if found and service is not None and service.type == ServiceType.GENERIC:
        service.type = ServiceType(fingerprints.service_type(found.key))
    await store_selectors(session, snapshot, analysis)
    return analysis
