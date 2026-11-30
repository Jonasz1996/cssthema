"""API-keys beheren (alleen Admin). Het geheim staat alleen in het antwoord van de POST."""

import uuid
from datetime import datetime

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field

from cssthema.api.deps import DbSession, client_ip
from cssthema.api.errors import Problem, ProblemError
from cssthema.api.v1.users import Admin
from cssthema.db.models import ApiKey
from cssthema.services import api_keys

router = APIRouter(prefix="/api-keys", tags=["api-keys"])


class ApiKeyOut(BaseModel):
    id: uuid.UUID
    name: str
    prefix: str = Field(description="Begin van de key (`ct_<prefix>_...`), om hem te herkennen.")
    owner: str
    read_only: bool
    created_at: datetime
    expires_at: datetime | None
    last_used_at: datetime | None
    revoked_at: datetime | None


class ApiKeyCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    read_only: bool = True
    expires_days: int | None = Field(default=365, ge=1, le=3650)


class ApiKeyCreated(ApiKeyOut):
    token: str = Field(description="De volledige key; wordt nooit opnieuw getoond.")


def _out(key: ApiKey, owner: str) -> ApiKeyOut:
    return ApiKeyOut(
        id=key.id,
        name=key.name,
        prefix=key.prefix,
        owner=owner,
        read_only=api_keys.is_read_only(key),
        created_at=key.created_at,
        expires_at=key.expires_at,
        last_used_at=key.last_used_at,
        revoked_at=key.revoked_at,
    )


@router.get("", response_model=list[ApiKeyOut], operation_id="api_keys_list")
async def list_api_keys(session: DbSession, me: Admin) -> list[ApiKeyOut]:
    del me
    return [_out(key, owner) for key, owner in await api_keys.list_keys(session)]


@router.post("", response_model=ApiKeyCreated, status_code=201, operation_id="api_keys_create")
async def create_api_key(
    body: ApiKeyCreate, request: Request, session: DbSession, me: Admin
) -> ApiKeyCreated:
    if getattr(request.state, "api_key_id", None) is not None:
        raise ProblemError(403, "api_key_forbidden", "Een API-key kan geen nieuwe API-key maken")
    key, token = await api_keys.create(
        session,
        me,
        name=body.name,
        read_only=body.read_only,
        expires_days=body.expires_days,
        ip=client_ip(request),
    )
    await session.refresh(key)
    return ApiKeyCreated(**_out(key, me.display_name).model_dump(), token=token)


@router.delete(
    "/{key_id}",
    status_code=204,
    operation_id="api_keys_revoke",
    responses={404: {"model": Problem, "description": "Key niet gevonden"}},
)
async def revoke_api_key(
    key_id: uuid.UUID, request: Request, session: DbSession, me: Admin
) -> Response:
    if await api_keys.revoke(session, key_id, me, client_ip(request)) is None:
        raise ProblemError(404, "not_found", "Key niet gevonden")
    return Response(status_code=204)
