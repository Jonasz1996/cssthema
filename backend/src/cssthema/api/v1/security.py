"""API-keys (eigen keys; een Admin ziet ze allemaal) en de audit-log (alleen Admin)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response, status
from sqlalchemy import select

from cssthema.api.deps import Ctx, CurrentUser, api_key_scopes
from cssthema.api.errors import Problem, ProblemError
from cssthema.db.models import AuditLog
from cssthema.db.models.enums import ApiKeyScope, UserRole
from cssthema.repositories import users as user_repo
from cssthema.schemas.security import (
    ApiKeyCreate,
    ApiKeyCreated,
    ApiKeyOut,
    AuditEntry,
    AuditPage,
)
from cssthema.services import api_keys as api_key_service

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


@router.get("/audit", response_model=AuditPage, operation_id="audit_list")
async def list_audit(
    request: Request,
    ctx: Ctx,
    user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    before_id: Annotated[int | None, Query(ge=1)] = None,
    action: Annotated[str | None, Query(max_length=80)] = None,
    entity_type: Annotated[str | None, Query(max_length=40)] = None,
) -> AuditPage:
    """Nieuwste eerst. Admin, of een API-key met scope `audit:read`."""
    scopes = api_key_scopes(request)
    if user.role != UserRole.ADMIN or (
        scopes is not None and ApiKeyScope.AUDIT_READ.value not in scopes
    ):
        raise ProblemError(
            403, "forbidden_role", "Alleen voor Admin", detail="De audit-log is voor Admins."
        )
    query = select(AuditLog).order_by(AuditLog.id.desc()).limit(limit + 1)
    if before_id is not None:
        query = query.where(AuditLog.id < before_id)
    if action:
        query = query.where(AuditLog.action.startswith(action))
    if entity_type:
        query = query.where(AuditLog.entity_type == entity_type)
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
