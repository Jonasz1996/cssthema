"""Host-koppelingen: welke thema's en scripts elke proxy host krijgt via `/host/<host>.css|.js`.

In NPM staat in elke proxy host dezelfde `sub_filter`-regel met `$host`; wat een host krijgt,
regel je hier (zie `services/host_service.py`).
"""

import json
import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Request, Response, status

from cssthema.api.deps import Ctx
from cssthema.api.errors import Problem
from cssthema.domain.hosts import HOSTNAME_RE
from cssthema.schemas.hosts import (
    EmailPreview,
    HostBinding,
    HostBindingInput,
    HostBulkRequest,
    HostBulkResult,
    HostCheckRequest,
    HostCheckStarted,
    HostDriftAccept,
    HostDriftAccepted,
    HostDriftOverview,
    HostHealthOverview,
    HostImportRequest,
    HostImportResult,
    HostNpmConfig,
    HostNpmOverview,
    HostOptions,
    HuisstijlPlan,
    HuisstijlRequest,
    NpmFetchRequest,
    NpmFetchResult,
    NpmVariant,
    RepoThemeUpdate,
    RepoThemeUpdateRequest,
)
from cssthema.services import host_health, host_service, huisstijl_service, npm_service

router = APIRouter(prefix="/hosts", tags=["hosts"])

Responses = dict[int | str, dict[str, Any]]

_NOT_FOUND: Responses = {404: {"model": Problem, "description": "Koppeling niet gevonden"}}
_CONFLICT: Responses = {
    409: {"model": Problem, "description": "`host_conflict`: die hostnaam heeft al een koppeling"}
}


@router.get(
    "",
    response_model=list[HostBinding],
    operation_id="hosts_list",
    summary="Alle host-koppelingen (`*` eerst)",
)
async def list_hosts(ctx: Ctx) -> list[HostBinding]:
    return await host_service.list_bindings(ctx)


@router.get(
    "/options",
    response_model=HostOptions,
    operation_id="hosts_options",
    summary="Te kiezen thema's en scripts, en de sub_filter-regel voor NPM",
)
async def host_options(ctx: Ctx) -> HostOptions:
    return await host_service.options(ctx)


@router.get(
    "/npm-config",
    response_model=HostNpmConfig,
    operation_id="hosts_npm_config",
    summary="Vast Advanced-blok voor één proxy host: de thema's van zijn koppeling als losse links",
    description=(
        "Alternatief voor de regel met `$host`: het blok noemt elk thema en script van de "
        "koppeling (of `*`) bij naam, zoals `<basis>/proxmox.css`. Na een wijziging op Hosts "
        "opnieuw kopiëren; de hostcontrole meldt een verouderd blok."
    ),
)
async def host_npm_config(ctx: Ctx, hostname: str, variant: NpmVariant = "main") -> HostNpmConfig:
    return await host_service.npm_config(ctx, hostname, variant)


@router.get(
    "/npm-config/overview",
    response_model=HostNpmOverview,
    operation_id="hosts_npm_overview",
    summary="Alle koppelingen voor `scripts/npm/regel.py --per-app`",
)
async def host_npm_overview(ctx: Ctx) -> HostNpmOverview:
    return await host_service.npm_overview(ctx)


@router.get(
    "/health",
    response_model=HostHealthOverview,
    operation_id="hosts_health",
    summary="Gezondheid per host: laatst geladen, ontbrekende onderdelen, laatste controle",
)
async def host_health_overview(ctx: Ctx) -> HostHealthOverview:
    return await host_service.health(ctx)


@router.post(
    "/check",
    response_model=HostCheckStarted,
    status_code=status.HTTP_202_ACCEPTED,
    operation_id="hosts_check",
    summary="Elke host met een eigen koppeling controleren (op de achtergrond)",
    description="Met `hostnames` alleen die hosts; de resultaten van de andere blijven staan.",
)
async def check_hosts(
    request: Request, ctx: Ctx, data: HostCheckRequest | None = None
) -> HostCheckStarted:
    only = None
    if data is not None and data.hostnames is not None:
        only = {name.strip().lower().rstrip(".") for name in data.hostnames}
    started = await host_health.start_check(
        request.app.state.sessionmaker,
        ctx.delivery.redis,
        ctx.settings,
        request.app.state.background_tasks,
        only=only,
    )
    return HostCheckStarted(started=started)


@router.get(
    "/drift",
    response_model=HostDriftOverview,
    operation_id="hosts_drift",
    summary="Hosts waar een app-update het thema breekt (of de app veranderde)",
    description="Uit de laatste controle. Bedoeld voor Zabbix/Uptime Kuma: `broken` leeg = ok.",
)
async def host_drift(ctx: Ctx) -> HostDriftOverview:
    return await host_service.drift_overview(ctx)


@router.post(
    "/drift/accept",
    response_model=HostDriftAccepted,
    operation_id="hosts_drift_accept",
    summary="De huidige pagina aanvaarden als nieuwe basis (melding wissen)",
)
async def accept_drift(data: HostDriftAccept, ctx: Ctx) -> HostDriftAccepted:
    names = None
    if data.hostnames is not None:
        names = [
            n.strip().lower() for n in data.hostnames if HOSTNAME_RE.fullmatch(n.strip().lower())
        ]
    accepted = await host_health.accept_drift(ctx.delivery.redis, names)
    return HostDriftAccepted(accepted=accepted)


@router.delete(
    "/seen/{hostname}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    operation_id="hosts_forget_seen",
    summary="Een host uit 'laatst geladen' halen",
)
async def forget_seen(hostname: str, ctx: Ctx) -> Response:
    if HOSTNAME_RE.fullmatch(hostname):
        await host_service.forget_unbound(ctx, [hostname])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/seen",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    operation_id="hosts_forget_all_seen",
    summary="Elke host zonder eigen koppeling uit 'laatst geladen' halen",
)
async def forget_all_seen(ctx: Ctx) -> Response:
    await host_service.forget_unbound(ctx)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/bulk",
    response_model=HostBulkResult,
    operation_id="hosts_bulk",
    summary="Veel koppelingen tegelijk: een naam toevoegen, weghalen of vervangen, of aan/uit",
)
async def bulk_hosts(data: HostBulkRequest, ctx: Ctx) -> HostBulkResult:
    return await host_service.bulk_update(ctx, data)


@router.post(
    "/npm",
    response_model=NpmFetchResult,
    operation_id="hosts_npm_fetch",
    summary="Proxy hosts lezen uit Nginx Proxy Manager (inloggen met 2FA; niets wordt bewaard)",
    responses={
        422: {"model": Problem, "description": "`npm_login_failed` of `validation_error`"},
        502: {"model": Problem, "description": "`npm_unavailable`"},
    },
)
async def npm_fetch(data: NpmFetchRequest, ctx: Ctx) -> NpmFetchResult:
    return await npm_service.fetch(ctx, data)


@router.post(
    "/huisstijl",
    response_model=HuisstijlPlan,
    operation_id="hosts_huisstijl",
    summary="Huisstijl op alle hosts: eerst een droge run, dan toepassen",
)
async def huisstijl(data: HuisstijlRequest, ctx: Ctx) -> HuisstijlPlan:
    return await huisstijl_service.run(ctx, data)


@router.get(
    "/huisstijl/updates",
    response_model=list[RepoThemeUpdate],
    operation_id="hosts_huisstijl_updates",
    summary="Thema's uit de repo die anders zijn dan hun live versie",
    description="Na een update van cssthema kan `themes/` nieuwere app-thema's hebben dan de "
    "versie op de server (een bestaand thema blijft staan). Deze lijst toont ze; "
    "`POST` publiceert de repo-versie als nieuwe versie.",
)
async def huisstijl_updates(ctx: Ctx) -> list[RepoThemeUpdate]:
    return await huisstijl_service.repo_updates(ctx)


@router.post(
    "/huisstijl/updates",
    response_model=list[RepoThemeUpdate],
    operation_id="hosts_huisstijl_updates_apply",
    summary="De repo-versie van deze thema's publiceren (nieuwe versie, terug te draaien)",
)
async def huisstijl_updates_apply(data: RepoThemeUpdateRequest, ctx: Ctx) -> list[RepoThemeUpdate]:
    return await huisstijl_service.apply_repo_updates(ctx, data.slugs)


@router.get(
    "/huisstijl/pakket/emails",
    response_model=list[EmailPreview],
    operation_id="hosts_huisstijl_emails",
    summary="De e-mails van het themapakket, ingevuld met voorbeeldgegevens",
)
async def huisstijl_emails(ctx: Ctx) -> list[EmailPreview]:
    return await huisstijl_service.emails(ctx)


@router.get(
    "/huisstijl/pakket",
    response_class=Response,
    operation_id="hosts_huisstijl_package",
    summary="Themapakket: huisstijl voor Authentik (login en e-mails) en NPM, als zip",
    responses={
        200: {
            "description": "Download (`Content-Disposition: attachment`)",
            "content": {"application/zip": {"schema": {"type": "string", "format": "binary"}}},
        }
    },
)
async def huisstijl_package(ctx: Ctx) -> Response:
    data = await huisstijl_service.package(ctx)
    filename = huisstijl_service.PACKAGE_FILENAME
    return Response(
        data,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post(
    "",
    response_model=HostBinding,
    status_code=status.HTTP_201_CREATED,
    operation_id="hosts_create",
    summary="Koppeling aanmaken",
    responses=_CONFLICT,
)
async def create_host(data: HostBindingInput, ctx: Ctx) -> HostBinding:
    return await host_service.create_binding(ctx, data)


@router.get(
    "/export",
    operation_id="hosts_export",
    response_class=Response,
    responses={200: {"content": {"application/json": {}}, "description": "Alle koppelingen"}},
    summary="Alle koppelingen als JSON-bestand (terug via de import)",
)
async def export_hosts(ctx: Ctx) -> Response:
    data = await host_service.export_bindings(ctx)
    stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M")
    return Response(
        content=json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="cssthema-hosts-{stamp}.json"'},
    )


@router.post(
    "/import",
    response_model=HostImportResult,
    operation_id="hosts_import",
    summary="Koppelingen overnemen uit een NPM-config (`# <host>` boven elke sub_filter) of uit "
    "een JSON-export van `GET /hosts/export`",
)
async def import_hosts(data: HostImportRequest, ctx: Ctx) -> HostImportResult:
    return await host_service.import_config(ctx, data)


@router.put(
    "/{binding_id}",
    response_model=HostBinding,
    operation_id="hosts_update",
    summary="Koppeling aanpassen",
    responses={**_NOT_FOUND, **_CONFLICT},
)
async def update_host(binding_id: uuid.UUID, data: HostBindingInput, ctx: Ctx) -> HostBinding:
    return await host_service.update_binding(ctx, binding_id, data)


@router.delete(
    "/{binding_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    operation_id="hosts_delete",
    summary="Koppeling verwijderen (de host volgt dan `*`)",
    responses=_NOT_FOUND,
)
async def delete_host(binding_id: uuid.UUID, ctx: Ctx) -> Response:
    await host_service.delete_binding(ctx, binding_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
