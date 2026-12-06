"""Diensten en snapshots uit de capture-zips van vastleggen.py (stappenplan D1/D2)."""

import hashlib
import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, File, Form, Query, Request, Response, UploadFile, status

from cssthema.api.deps import Ctx
from cssthema.api.deps import api_key_scopes as api_key_scope_list
from cssthema.api.errors import Problem, ProblemError
from cssthema.domain.auth import api_keys as api_keys_domain
from cssthema.logging import get_logger
from cssthema.schemas.captures import (
    AgentCleanupRequest,
    AgentCleanupResult,
    AgentSnapshotResult,
    CaptureImportResult,
    PageUploadResult,
    ServiceSummary,
    SnapshotAnalysis,
    SnapshotChanges,
    SnapshotDocument,
    UrlImportRequest,
    UrlImportResult,
    VersionProposal,
)
from cssthema.services import (
    capture_import,
    host_health,
    page_upload,
    service_catalog,
    url_import,
)
from cssthema.services.errors import NotFoundError

router = APIRouter(tags=["services"])

# De zip van cf-agent is hoogstens 640 kB; ruim daarboven is geen agent meer.
log = get_logger(__name__)

MAX_AGENT_ZIP = 4 * 1024 * 1024
# Hoogstens zoveel pagina's per key per venster: ruim boven "Nu ophalen" voor ±100 hosts met
# extra pagina's, maar een agent of script dat in een lus blijft sturen stopt hier.
AGENT_PUSH_LIMIT = 600
AGENT_PUSH_WINDOW = 300


async def _start_drift_check(request: Request, ctx: Ctx) -> bool:
    """Start de thema-controle; False als er al een liep (of ze niet kon starten)."""
    state = request.app.state
    try:
        return await host_health.start_check(
            state.sessionmaker, ctx.delivery.redis, ctx.settings, state.background_tasks
        )
    except Exception:
        log.warning("agent_drift_check_not_started", exc_info=True)
        return False


async def _agent_push_allowed(ctx: Ctx, key_id: object) -> int | None:
    """Telt de push van deze key; geeft de wachttijd in seconden als de grens bereikt is.

    Zonder Redis (of bij een fout) laat hij door: de grens beschermt, ze mag niets breken.
    """
    if key_id is None:
        return None
    name = f"cssthema:agent-push:{key_id}"
    try:
        redis = ctx.delivery.redis
        count = int(await redis.incr(name))
        if count == 1:
            await redis.expire(name, AGENT_PUSH_WINDOW)
        if count <= AGENT_PUSH_LIMIT:
            return None
        ttl = int(await redis.ttl(name))
    except Exception:
        log.warning("agent_push_limit_unavailable", exc_info=True)
        return None
    return ttl if ttl > 0 else AGENT_PUSH_WINDOW


Responses = dict[int | str, dict[str, Any]]
_NOT_FOUND: Responses = {404: {"model": Problem, "description": "Niet gevonden"}}


@router.post(
    "/captures",
    response_model=CaptureImportResult,
    operation_id="captures_import",
    summary="Een zip van vastleggen.py importeren als diensten en snapshots",
    responses={422: {"model": Problem, "description": "Geen geldige capture-zip"}},
)
async def import_capture(
    ctx: Ctx,
    file: Annotated[UploadFile, File(description="Zip (of een deel) van vastleggen.py")],
) -> CaptureImportResult:
    data = await file.read(ctx.settings.capture_max_bytes + 1)
    return await capture_import.import_zip(ctx, file.filename or "capture.zip", data)


@router.post(
    "/pages",
    response_model=PageUploadResult,
    operation_id="pages_upload",
    summary="Een opgeslagen webpagina (.html of .zip met de bestanden) als snapshot",
    responses={422: {"model": Problem, "description": "Geen bruikbare webpagina"}},
)
async def upload_page(
    ctx: Ctx,
    file: Annotated[
        UploadFile, File(description="De pagina (.html), of een zip met de pagina en zijn map")
    ],
    hostname: Annotated[
        str | None, Form(max_length=300, description="Host van de app; anders uit de pagina")
    ] = None,
    page: Annotated[
        str | None, Form(max_length=100, description="Naam van de pagina; anders de bestandsnaam")
    ] = None,
) -> PageUploadResult:
    data = await file.read(ctx.settings.capture_max_bytes + 1)
    return await page_upload.import_page(
        ctx, file.filename or "pagina.html", data, hostname or None, page or None
    )


@router.post(
    "/agent-snapshots",
    response_model=AgentSnapshotResult,
    operation_id="agent_snapshots_push",
    summary="Een agent (ClusterForge) levert de pagina van zijn eigen app aan",
    description="Zoals `/pages`, maar voor een agent op de node van de app: een zip met de "
    "HTML (`index.html`) en de gelinkte CSS, afbeeldingen en fonts in `index_files/`. "
    "Dezelfde HTML en CSS als de vorige keer laat de snapshot staan (`unchanged`). Gebruik een "
    "API-key met scope `snapshots:push` (Beheer → API-keys): die kan niets anders.",
    responses={
        403: {"model": Problem, "description": "Key zonder snapshots:push of services:write"},
        409: {"model": Problem, "description": "Al 20 agent-pagina's voor deze host"},
        413: {"model": Problem, "description": "Zip groter dan 4 MB"},
        422: {"model": Problem, "description": "Geen bruikbare webpagina"},
        429: {"model": Problem, "description": "Te veel pagina's van deze key; zie Retry-After"},
    },
)
async def push_agent_snapshot(
    request: Request,
    ctx: Ctx,
    file: Annotated[UploadFile, File(description="Zip met index.html en index_files/")],
    hostname: Annotated[str, Form(max_length=300, description="Publieke host van de app")],
    page: Annotated[str, Form(max_length=100, description="Naam van de pagina")] = "start",
    app: Annotated[str | None, Form(max_length=120)] = None,
    app_version: Annotated[str | None, Form(max_length=120)] = None,
    node: Annotated[str | None, Form(max_length=120)] = None,
    cluster: Annotated[str | None, Form(max_length=120)] = None,
    path: Annotated[str | None, Form(max_length=500, description="Opgevraagd pad")] = None,
) -> AgentSnapshotResult:
    scopes = api_key_scope_list(request)
    if scopes is not None and not api_keys_domain.may_push(scopes):
        raise ProblemError(
            403,
            "forbidden_scope",
            "Scope ontbreekt",
            detail="Deze key mag geen pagina's aanleveren: geef hem scope snapshots:push.",
        )
    wait = await _agent_push_allowed(ctx, getattr(request.state, "api_key_id", None))
    if wait is not None:
        raise ProblemError(
            429,
            "rate_limited",
            "Te veel pagina's",
            detail=f"Hoogstens {AGENT_PUSH_LIMIT} pagina's per {AGENT_PUSH_WINDOW // 60} minuten "
            f"per key; probeer over {wait} s opnieuw.",
            headers={"Retry-After": str(wait)},
        )
    data = await file.read(MAX_AGENT_ZIP + 1)
    if len(data) > MAX_AGENT_ZIP:
        raise ProblemError(
            413,
            "too_large",
            "Pagina te groot",
            detail=f"Een agent levert hoogstens {MAX_AGENT_ZIP >> 20} MB aan.",
        )
    agent = {
        "app": app or "",
        "app_versie": app_version or "",
        "node": node or "",
        "cluster": cluster or "",
        "pad": path or "",
    }
    result = await page_upload.import_page(
        ctx, file.filename or "index.zip", data, hostname, page or "start", agent=agent
    )
    if not result.unchanged:
        # De app veranderde (meestal een update, ClusterForge deployde net): de thema-controle
        # meteen draaien in plaats van op de volgende ronde te wachten (B9, #91). Loopt er al
        # een, dan neemt die het mee.
        result.host_check_started = await _start_drift_check(request, ctx)
    if result.version_changed and result.snapshot_id is not None:
        # V4: na een app-update staat het voorstel meteen klaar in de draft (nooit gepubliceerd).
        # Een fout hier mag de push zelf niet doen mislukken: de snapshot staat al.
        try:
            result.version_proposal = await service_catalog.version_proposal(
                ctx, result.snapshot_id
            )
        except NotFoundError:
            await ctx.session.rollback()
        except Exception:
            await ctx.session.rollback()
            log.exception("version_proposal_failed", snapshot=str(result.snapshot_id))
    return result


@router.post(
    "/pages/url",
    response_model=UrlImportResult,
    operation_id="pages_import_url",
    summary="Een pagina via haar URL ophalen (HTML, CSS, afbeeldingen; geen scripts) als snapshot",
    responses={422: {"model": Problem, "description": "URL niet op te halen of geweigerd"}},
)
async def import_url(ctx: Ctx, body: UrlImportRequest) -> UrlImportResult:
    return await url_import.import_url(
        ctx, body.url, body.hostname, body.page, verify_tls=body.verify_tls
    )


@router.post(
    "/snapshots/{snapshot_id}/refetch",
    response_model=UrlImportResult,
    operation_id="snapshots_refetch",
    summary="Een via URL geïmporteerde pagina opnieuw ophalen (zelfde URL, hostnaam en pagina)",
    responses={
        422: {"model": Problem, "description": "Geen URL-import, of niet op te halen"},
        **_NOT_FOUND,
    },
)
async def refetch_snapshot(snapshot_id: uuid.UUID, ctx: Ctx) -> UrlImportResult:
    return await url_import.refetch_snapshot(ctx, snapshot_id)


@router.get(
    "/services",
    response_model=list[ServiceSummary],
    operation_id="services_list",
    summary="Diensten met hun snapshots (nieuwste eerst)",
    description="Met `source=clusterforge` alleen diensten waarvan ClusterForge een pagina "
    "aanlevert; met `changed_since` alleen diensten met een pagina die sindsdien veranderde "
    "(volgens ClusterForge, anders de opname of import); met `node` alleen diensten met een "
    "pagina van de agent op die node. Handig voor scripts en Zabbix.",
)
async def list_services(
    ctx: Ctx,
    source: Annotated[
        Literal["clusterforge"] | None, Query(description="Alleen pagina's van deze bron")
    ] = None,
    changed_since: Annotated[
        datetime | None, Query(description="ISO-tijd, bv. 2026-12-01T00:00:00Z")
    ] = None,
    node: Annotated[
        str | None, Query(max_length=120, description="Alleen pagina's van de agent op deze node")
    ] = None,
) -> list[ServiceSummary]:
    services = await service_catalog.list_services(ctx)
    return service_catalog.filter_services(
        services, source=source, changed_since=changed_since, node=node
    )


@router.post(
    "/services/agent-cleanup",
    response_model=AgentCleanupResult,
    operation_id="services_agent_cleanup",
    summary="Agent-snapshots die ClusterForge al lang niet meer zag opruimen",
)
async def agent_cleanup(body: AgentCleanupRequest, ctx: Ctx) -> AgentCleanupResult:
    return await service_catalog.cleanup_agent_snapshots(ctx, body.days)


@router.delete(
    "/services/{service_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    operation_id="services_delete",
    summary="Dienst verwijderen (met zijn snapshots en hun bestanden)",
    responses=_NOT_FOUND,
)
async def delete_service(service_id: uuid.UUID, ctx: Ctx) -> Response:
    await service_catalog.delete_service(ctx, service_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _matches(if_none_match: str | None, etag: str) -> bool:
    """`If-None-Match` past bij de ETag; nginx maakt hem zwak (`W/`) als hij comprimeert."""
    return if_none_match is not None and any(
        part.strip().removeprefix("W/") in (etag, "*") for part in if_none_match.split(",")
    )


@router.get(
    "/snapshots/{snapshot_id}/document",
    response_model=SnapshotDocument,
    operation_id="snapshots_document",
    summary="HTML en stylesheets van een snapshot, voor de preview in de editor",
    responses={304: {"description": "Niet gewijzigd (If-None-Match)"}, **_NOT_FOUND},
)
async def snapshot_document(snapshot_id: uuid.UUID, request: Request, ctx: Ctx) -> Response:
    # Tot 1,6 MB per document. Het id blijft bij een nieuwe import van dezelfde pagina, de
    # inhoud niet: dus geen `immutable`, wel een ETag op de inhoud zodat de browser bij elke
    # editor-load alleen een 304 krijgt.
    document = await service_catalog.snapshot_document(ctx, snapshot_id)
    body = document.model_dump_json().encode("utf-8")
    etag = f'"sha256-{hashlib.sha256(body).hexdigest()[:32]}"'
    headers = {"ETag": etag, "Cache-Control": "private, no-cache"}
    if _matches(request.headers.get("if-none-match"), etag):
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    return Response(body, media_type="application/json", headers=headers)


@router.get(
    "/snapshots/{snapshot_id}/changes",
    response_model=SnapshotChanges,
    operation_id="snapshots_changes",
    summary="CSS-verschil met de vorige versie van deze pagina (na een app-update)",
    responses={304: {"description": "Niet gewijzigd (If-None-Match)"}, **_NOT_FOUND},
)
async def snapshot_changes(snapshot_id: uuid.UUID, request: Request, ctx: Ctx) -> Response:
    # Het diffen kost tijd en het verschil verandert alleen bij een nieuwe pagina: eerst een
    # goedkope ETag uit de ids van de inhoud, en bij een match meteen 304.
    etag = await service_catalog.snapshot_changes_tag(ctx, snapshot_id)
    headers = {"ETag": etag, "Cache-Control": "private, no-cache"} if etag else {}
    if etag and _matches(request.headers.get("if-none-match"), etag):
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    changes = await service_catalog.snapshot_changes(ctx, snapshot_id)
    return Response(changes.model_dump_json(), media_type="application/json", headers=headers)


@router.post(
    "/snapshots/{snapshot_id}/version-proposal",
    response_model=VersionProposal,
    operation_id="snapshots_version_proposal",
    summary="Na een app-update: automatisch blok voor nieuwe lichte regels in de draft (V3)",
    description="Per thema van de dienst een blok `/* cssthema: automatisch na <app> <versie> */` "
    "met palet-tokens in de draft; een vorig automatisch blok wordt vervangen. Publiceert niets.",
    responses=_NOT_FOUND,
)
async def version_proposal(snapshot_id: uuid.UUID, ctx: Ctx) -> VersionProposal:
    return await service_catalog.version_proposal(ctx, snapshot_id)


@router.get(
    "/snapshots/{snapshot_id}/analysis",
    response_model=SnapshotAnalysis,
    operation_id="snapshots_analysis",
    summary="DOM-analyse van een snapshot: classes, id's, variabelen, componenten, structuur",
    responses=_NOT_FOUND,
)
async def snapshot_analysis(snapshot_id: uuid.UUID, ctx: Ctx) -> SnapshotAnalysis:
    return await service_catalog.snapshot_analysis(ctx, snapshot_id)


@router.get(
    "/assets/{asset_id}",
    response_class=Response,
    operation_id="assets_image",
    summary="Een screenshot uit een capture",
    responses={
        200: {"content": {"image/jpeg": {}}, "description": "De afbeelding"},
        **_NOT_FOUND,
    },
)
async def asset_image(asset_id: uuid.UUID, ctx: Ctx) -> Response:
    data, content_type = await service_catalog.image(ctx, asset_id)
    return Response(
        data,
        media_type=content_type,
        headers={
            "Cache-Control": "private, max-age=86400, immutable",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        },
    )
