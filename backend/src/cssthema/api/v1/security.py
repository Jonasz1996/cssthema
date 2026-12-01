"""API-keys (eigen keys; een Admin ziet ze allemaal) en de audit-log (alleen Admin)."""

import csv
import io
import json
import uuid
from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Query, Request, Response, status
from sqlalchemy import ColumnElement, Select, or_, select

from cssthema.api.deps import Ctx, CurrentUser, api_key_scopes
from cssthema.api.errors import Problem, ProblemError
from cssthema.db.models import AuditLog, User
from cssthema.db.models.enums import ApiKeyScope, UserRole
from cssthema.repositories import users as user_repo
from cssthema.schemas.security import (
    ApiKeyCreate,
    ApiKeyCreated,
    ApiKeyOut,
    ApiKeyRename,
    AuditEntry,
    AuditPage,
)
from cssthema.services import api_keys as api_key_service
from cssthema.services import sso_settings, system_info

router = APIRouter(tags=["security"])


def _no_key(request: Request) -> None:
    """Keys beheren kan alleen aangemeld in het dashboard, niet met een key zelf."""
    if api_key_scopes(request) is not None:
        raise ProblemError(
            403,
            "forbidden_api_key",
            "Niet met een API-key",
            detail="API-keys beheer je in het dashboard (Beheer), niet met een API-key.",
        )


@router.get("/api-keys", response_model=list[ApiKeyOut], operation_id="api_keys_list")
async def list_api_keys(request: Request, ctx: Ctx, user: CurrentUser) -> list[ApiKeyOut]:
    _no_key(request)
    rows = await api_key_service.list_keys(ctx, all_users=user.role == UserRole.ADMIN)
    return [ApiKeyOut.model_validate(row) for row in rows]


@router.post(
    "/api-keys",
    response_model=ApiKeyCreated,
    status_code=status.HTTP_201_CREATED,
    operation_id="api_keys_create",
    responses={422: {"model": Problem, "description": "Ongeldige naam, scopes of vervaldatum"}},
)
async def create_api_key(
    body: ApiKeyCreate, request: Request, ctx: Ctx, user: CurrentUser
) -> ApiKeyCreated:
    _no_key(request)
    row, token = await api_key_service.create_key(
        ctx, user, name=body.name, scopes=body.scopes, expires_at=body.expires_at
    )
    return ApiKeyCreated(**ApiKeyOut.model_validate(row).model_dump(), secret=token)


@router.patch(
    "/api-keys/{key_id}",
    response_model=ApiKeyOut,
    operation_id="api_keys_rename",
    responses={404: {"model": Problem, "description": "Key niet gevonden"}},
)
async def rename_api_key(
    key_id: uuid.UUID, body: ApiKeyRename, request: Request, ctx: Ctx, user: CurrentUser
) -> ApiKeyOut:
    """Een key hernoemen (R10-6). Eigen keys; een Admin ook die van anderen."""
    _no_key(request)
    row = await api_key_service.rename_key(
        ctx, key_id, body.name, any_user=user.role == UserRole.ADMIN
    )
    return ApiKeyOut.model_validate(row)


@router.delete(
    "/api-keys/{key_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="api_keys_revoke",
    responses={404: {"model": Problem, "description": "Key niet gevonden"}},
)
async def revoke_api_key(
    key_id: uuid.UUID, request: Request, ctx: Ctx, user: CurrentUser
) -> Response:
    _no_key(request)
    await api_key_service.revoke_key(ctx, key_id, any_user=user.role == UserRole.ADMIN)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _audit_reader(request: Request, user: User) -> None:
    scopes = api_key_scopes(request)
    if user.role != UserRole.ADMIN or (
        scopes is not None and ApiKeyScope.AUDIT_READ.value not in scopes
    ):
        raise ProblemError(
            403, "forbidden_role", "Alleen voor Admin", detail="De audit-log is voor Admins."
        )


AUDIT_EXPORT_MAX = 100_000
AUDIT_CSV_COLUMNS = (
    "id", "tijd", "wie", "via_api_key", "actie", "object", "object_id", "ip", "request_id",
    "wijzigingen",
)  # fmt: skip


@router.get(
    "/audit/export.csv",
    operation_id="audit_export",
    response_class=Response,
    responses={200: {"content": {"text/csv": {}}, "description": "De audit-log als CSV"}},
    summary="De audit-log als CSV (R3-10), oudste eerst",
)
async def export_audit(
    request: Request,
    ctx: Ctx,
    user: CurrentUser,
    action: Annotated[str | None, Query(max_length=80)] = None,
    since: Annotated[date | None, Query(description="Vanaf deze dag (UTC), inclusief")] = None,
    until: Annotated[date | None, Query(description="Tot en met deze dag (UTC)")] = None,
    actor: Annotated[
        uuid.UUID | None, Query(description="Alleen wat deze gebruiker of API-key deed (R9-7)")
    ] = None,
) -> Response:
    """Admin, of een API-key met scope `audit:read`. Hoogstens 100 000 regels (de nieuwste)."""
    _audit_reader(request, user)
    query = select(AuditLog).order_by(AuditLog.id.desc()).limit(AUDIT_EXPORT_MAX)
    if action:
        query = query.where(AuditLog.action.startswith(action))
    query = _in_period(query, since, until)
    if actor is not None:
        query = query.where(_by_actor(actor))
    rows = list(reversed((await ctx.session.scalars(query)).all()))
    names = await user_repo.display_names(ctx.session, (row.actor_user_id for row in rows))
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(AUDIT_CSV_COLUMNS)
    for row in rows:
        writer.writerow(
            [
                row.id,
                row.at.isoformat(),
                _csv_safe(names.get(row.actor_user_id, "") if row.actor_user_id else ""),
                row.actor_api_key_id or "",
                row.action,
                row.entity_type or "",
                row.entity_id or "",
                row.ip or "",
                row.request_id or "",
                _csv_safe(json.dumps(row.changes or {}, ensure_ascii=False, sort_keys=True)),
            ]
        )
    filename = f"cssthema-audit-{datetime.now(UTC):%Y%m%d-%H%M}.csv"
    return Response(
        content="\ufeff" + out.getvalue(),  # BOM: Excel leest dan UTF-8
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _in_period(query: Select[Any], since: date | None, until: date | None) -> Select[Any]:
    """Alleen regels van `since` tot en met `until` (dagen in UTC), elk optioneel."""
    if since:
        query = query.where(AuditLog.at >= datetime.combine(since, time.min, tzinfo=UTC))
    if until:
        end = datetime.combine(until + timedelta(days=1), time.min, tzinfo=UTC)
        query = query.where(AuditLog.at < end)
    return query


def _by_actor(actor: uuid.UUID) -> ColumnElement[bool]:
    """Een gebruiker of een API-key: het id is uniek over beide (UUIDv7)."""
    return or_(AuditLog.actor_user_id == actor, AuditLog.actor_api_key_id == actor)


def _csv_safe(value: str) -> str:
    """Geen formules in Excel/LibreOffice (CSV-injectie): een ' ervoor."""
    return f"'{value}" if value[:1] in ("=", "+", "-", "@", "\t", "\r") else value


@router.get("/system", response_model=system_info.SystemInfo, operation_id="system_info")
async def get_system_info(request: Request, ctx: Ctx, user: CurrentUser) -> system_info.SystemInfo:
    """Versies, databasegrootte, Redis en vrije schijfruimte (R4-10). Alleen Admin (of een
    API-key met `audit:read`)."""
    _audit_reader(request, user)
    settings = await sso_settings.effective(ctx.session, request.app.state.settings)
    return await system_info.collect(
        ctx.session,
        request.app.state.redis,
        settings,
        getattr(request.app.state, "oidc_transport", None),
    )


@router.get("/audit", response_model=AuditPage, operation_id="audit_list")
async def list_audit(
    request: Request,
    ctx: Ctx,
    user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    before_id: Annotated[int | None, Query(ge=1)] = None,
    action: Annotated[str | None, Query(max_length=80)] = None,
    entity_type: Annotated[str | None, Query(max_length=40)] = None,
    since: Annotated[date | None, Query(description="Vanaf deze dag (UTC), inclusief")] = None,
    until: Annotated[date | None, Query(description="Tot en met deze dag (UTC)")] = None,
    actor: Annotated[
        uuid.UUID | None, Query(description="Alleen wat deze gebruiker of API-key deed (R9-7)")
    ] = None,
) -> AuditPage:
    """Nieuwste eerst. Admin, of een API-key met scope `audit:read`."""
    _audit_reader(request, user)
    query = select(AuditLog).order_by(AuditLog.id.desc()).limit(limit + 1)
    if before_id is not None:
        query = query.where(AuditLog.id < before_id)
    if action:
        query = query.where(AuditLog.action.startswith(action))
    if entity_type:
        query = query.where(AuditLog.entity_type == entity_type)
    if actor is not None:
        query = query.where(_by_actor(actor))
    query = _in_period(query, since, until)
    rows = list((await ctx.session.scalars(query)).all())
    more = len(rows) > limit
    rows = rows[:limit]
    names = await user_repo.display_names(ctx.session, (row.actor_user_id for row in rows))
    items = []
    for row in rows:
        entry = AuditEntry.model_validate(row)
        entry.actor_name = names.get(row.actor_user_id) if row.actor_user_id else None
        items.append(entry)
    return AuditPage(items=items, next_before_id=rows[-1].id if more and rows else None)
