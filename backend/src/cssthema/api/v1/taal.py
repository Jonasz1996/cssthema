"""Taal van het dashboard: je eigen keuze (elk account) en de standaard (alleen Admin)."""

from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from cssthema.api.deps import CurrentUser, DbSession, client_ip
from cssthema.api.errors import Problem, ProblemError
from cssthema.api.v1.sso_settings import AdminSession
from cssthema.config import Settings
from cssthema.db.models import AuditLog
from cssthema.services import taal

router = APIRouter(tags=["settings"])


class OwnLanguage(BaseModel):
    language: str | None = Field(
        default=None, max_length=16, description="Taalcode zoals en of nl; null = standaardtaal."
    )


class DefaultLanguage(BaseModel):
    language: str
    source: Literal["omgeving", "dashboard", "standaard"] = Field(
        description="omgeving: DEFAULT_LANGUAGE (hier alleen-lezen); dashboard: hier bewaard."
    )


class DefaultLanguageUpdate(BaseModel):
    language: str = Field(max_length=16)


def _check(code: str) -> None:
    if not taal.valid(code):
        raise ProblemError(422, "invalid_language", "Ongeldige taal", detail=code)


@router.put(
    "/account/taal",
    response_model=OwnLanguage,
    operation_id="account_language_update",
    responses={422: {"model": Problem, "description": "Ongeldige taalcode"}},
)
async def update_own_language(
    body: OwnLanguage, session: DbSession, user: CurrentUser
) -> OwnLanguage:
    """Je eigen taal voor het dashboard (geldt op elke browser waar je aanmeldt)."""
    code = (body.language or "").strip() or None
    if code is not None:
        _check(code)
    user.language = code
    await session.commit()
    return OwnLanguage(language=code)


@router.get("/settings/taal", response_model=DefaultLanguage, operation_id="language_default_get")
async def get_default(request: Request, session: DbSession, _: AdminSession) -> DefaultLanguage:
    language, source = await taal.default_language(session, request.app.state.settings)
    return DefaultLanguage(language=language, source=source)


@router.put(
    "/settings/taal",
    response_model=DefaultLanguage,
    operation_id="language_default_update",
    responses={
        409: {"model": Problem, "description": "Vast via DEFAULT_LANGUAGE"},
        422: {"model": Problem, "description": "Ongeldige taalcode"},
    },
)
async def update_default(
    body: DefaultLanguageUpdate, request: Request, session: DbSession, user: AdminSession
) -> DefaultLanguage:
    """De standaardtaal van deze installatie, voor accounts zonder eigen keuze."""
    settings: Settings = request.app.state.settings
    code = body.language.strip()
    _check(code)
    if settings.default_language.strip():
        raise ProblemError(
            409, "language_from_env", "Ingesteld via DEFAULT_LANGUAGE", detail="DEFAULT_LANGUAGE"
        )
    before, _source = await taal.default_language(session, settings)
    await taal.save_default(session, code, actor=user.id)
    if before != code:
        session.add(
            AuditLog(
                actor_user_id=user.id,
                action="settings.language_updated",
                entity_type="setting",
                ip=client_ip(request),
                changes={"standaard": [before, code]},
            )
        )
        await session.commit()
    language, source = await taal.default_language(session, settings)
    return DefaultLanguage(language=language, source=source)
