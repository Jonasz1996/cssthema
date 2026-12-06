"""Beheer > Authentik: OIDC instellen zonder env-variabelen (alleen Admin, alleen met een sessie).

Het client secret gaat er alleen in (versleuteld bewaard) en komt er nooit meer uit.
"""

from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit, urlunsplit

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select

from cssthema.api.deps import DbSession, api_key_scopes, client_ip
from cssthema.api.errors import Problem, ProblemError
from cssthema.api.v1.users import Admin
from cssthema.config import Settings
from cssthema.db.models import User
from cssthema.services import oidc_login, sso_settings

router = APIRouter(prefix="/settings/sso", tags=["settings"])

Groups = Annotated[list[Annotated[str, Field(max_length=120)]], Field(max_length=20)]


async def require_admin_session(request: Request, user: Admin) -> User:
    """Een API-key mag Authentik niet instellen, ook niet die van een admin."""
    if api_key_scopes(request) is not None:
        raise ProblemError(
            403,
            "session_required",
            "Alleen vanuit het dashboard",
            detail="Authentik instellen kan niet met een API-key; meld je aan op het dashboard.",
        )
    return user


AdminSession = Annotated[User, Depends(require_admin_session)]


class SsoSettings(BaseModel):
    source: Literal["omgeving", "dashboard", "uit"] = Field(
        description="omgeving: OIDC_* in de env (alleen-lezen hier); dashboard: wat hier "
        "bewaard is staat aan; uit: Authentik staat niet aan."
    )
    active: bool = Field(description="Staat Authentik nu aan als extra aanmeldweg?")
    auth_mode: str
    enabled: bool
    issuer: str
    client_id: str
    secret_set: bool = Field(description="Er is een client secret bewaard (nooit zelf getoond).")
    secret_ok: bool = Field(description="Het bewaarde secret is leesbaar met de huidige sleutel.")
    redirect_uri: str = Field(description="Vaste redirect-URI; leeg = afgeleid van het adres.")
    redirect_uri_default: str = Field(description="De redirect-URI voor dit adres.")
    launch_url: str = Field(
        description="Startadres voor de tegel in Authentik: meldt meteen aan via Authentik."
    )
    linked_accounts: int = Field(
        description="Aantal actieve accounts dat via Authentik kan aanmelden (gekoppeld)."
    )
    admin_groups: list[str]
    editor_groups: list[str]
    viewer_groups: list[str]
    logout_at_provider: bool
    auto_create: bool
    updated_at: datetime | None = None


class SsoSettingsUpdate(BaseModel):
    enabled: bool
    issuer: str = Field(default="", max_length=500)
    client_id: str = Field(default="", max_length=200)
    client_secret: str | None = Field(
        default=None,
        max_length=500,
        description="Leeg of weggelaten: het bewaarde secret blijft staan.",
    )
    redirect_uri: str = Field(default="", max_length=500)
    admin_groups: Groups = Field(default_factory=lambda: ["cssthema-admins"])
    editor_groups: Groups = Field(default_factory=lambda: ["cssthema-editors"])
    viewer_groups: Groups = Field(default_factory=lambda: ["cssthema-viewers"])
    logout_at_provider: bool = True
    auto_create: bool = False


class SsoTest(BaseModel):
    issuer: str = Field(max_length=500)


class SsoTestResult(BaseModel):
    reachable: bool
    ms: int
    error: str | None = None


def _default_redirect(request: Request) -> str:
    return str(request.url_for("auth_oidc_callback"))


def _launch_url(redirect_uri: str) -> str:
    """De start-URL naast de callback (zelfde host), zodat de Authentik-tegel meteen aanmeldt."""
    parts = urlsplit(redirect_uri)
    return urlunsplit((parts.scheme, parts.netloc, "/api/v1/auth/oidc/start", "", ""))


async def _linked_accounts(session: DbSession) -> int:
    count = await session.scalar(
        select(func.count())
        .select_from(User)
        .where(
            User.is_active.is_(True),
            or_(User.sso_subject.is_not(None), User.oidc_subject.startswith("oidc:")),
        )
    )
    return int(count or 0)


async def _view(request: Request, session: DbSession) -> SsoSettings:
    base: Settings = request.app.state.settings
    effective = await sso_settings.effective(session, base)
    common = {
        "source": sso_settings.source(base, effective),
        "active": effective.sso_enabled,
        "auth_mode": base.auth_mode,
        "redirect_uri_default": _default_redirect(request),
        "launch_url": _launch_url(effective.oidc_redirect_uri or _default_redirect(request)),
        "linked_accounts": await _linked_accounts(session),
    }
    if sso_settings.from_env(base):
        return SsoSettings(
            **common,
            enabled=base.sso_enabled,
            issuer=base.oidc_issuer,
            client_id=base.oidc_client_id,
            secret_set=bool(base.oidc_client_secret.get_secret_value()),
            secret_ok=True,
            redirect_uri=base.oidc_redirect_uri,
            admin_groups=base.oidc_admin_groups,
            editor_groups=base.oidc_editor_groups,
            viewer_groups=base.oidc_viewer_groups,
            logout_at_provider=base.oidc_logout_at_provider,
            auto_create=base.oidc_auto_create,
        )
    loaded = await sso_settings.load(session, base)
    stored = loaded.stored
    return SsoSettings(
        **common,
        enabled=stored.enabled,
        issuer=stored.issuer,
        client_id=stored.client_id,
        secret_set=loaded.secret_set,
        secret_ok=loaded.secret_ok,
        redirect_uri=stored.redirect_uri,
        admin_groups=stored.admin_groups,
        editor_groups=stored.editor_groups,
        viewer_groups=stored.viewer_groups,
        logout_at_provider=stored.logout_at_provider,
        auto_create=stored.auto_create,
        updated_at=loaded.updated_at,
    )


@router.get("", response_model=SsoSettings, operation_id="sso_settings_get")
async def get_sso_settings(request: Request, session: DbSession, _: AdminSession) -> SsoSettings:
    """Hoe Authentik nu ingesteld is. Het client secret zelf komt nooit terug."""
    return await _view(request, session)


@router.put(
    "",
    response_model=SsoSettings,
    operation_id="sso_settings_put",
    responses={
        409: {"model": Problem},
        422: {"model": Problem, "description": "Instellingen kloppen niet"},
    },
)
async def put_sso_settings(
    body: SsoSettingsUpdate, request: Request, session: DbSession, user: AdminSession
) -> SsoSettings:
    """Bewaren. Staan OIDC_* in de env, dan wint die en kan het hier niet (409)."""
    base: Settings = request.app.state.settings
    if sso_settings.from_env(base):
        raise ProblemError(
            409,
            "sso_from_env",
            "Ingesteld via de omgeving",
            detail="OIDC_ISSUER/OIDC_CLIENT_ID/OIDC_CLIENT_SECRET of AUTH_MODE=oidc staan in de "
            "env (ClusterForge of cssthema.env); pas Authentik daar aan of haal ze daar weg.",
        )
    try:
        await sso_settings.save(
            session,
            base,
            sso_settings.Stored(
                enabled=body.enabled,
                issuer=body.issuer,
                client_id=body.client_id,
                redirect_uri=body.redirect_uri,
                admin_groups=list(body.admin_groups),
                editor_groups=list(body.editor_groups),
                viewer_groups=list(body.viewer_groups),
                logout_at_provider=body.logout_at_provider,
                auto_create=body.auto_create,
            ),
            client_secret=body.client_secret,
            actor=user.id,
            ip=client_ip(request),
        )
    except sso_settings.InvalidSsoSettingsError as exc:
        raise ProblemError(
            422, "sso_invalid", "Authentik-instellingen kloppen niet", detail=str(exc)
        ) from exc
    return await _view(request, session)


@router.post(
    "/test",
    response_model=SsoTestResult,
    operation_id="sso_settings_test",
    responses={422: {"model": Problem, "description": "Ongeldige issuer"}},
)
async def test_sso_settings(body: SsoTest, request: Request, _: AdminSession) -> SsoTestResult:
    """Is `<issuer>/.well-known/openid-configuration` bereikbaar vanaf deze server?"""
    try:
        issuer = sso_settings.validate_url(body.issuer, "Issuer")
    except sso_settings.InvalidSsoSettingsError as exc:
        raise ProblemError(422, "sso_invalid", "Ongeldige issuer", detail=str(exc)) from exc
    if not issuer:
        raise ProblemError(422, "sso_invalid", "Ongeldige issuer", detail="Vul de issuer in.")
    probe_settings = request.app.state.settings.model_copy(update={"oidc_issuer": issuer})
    async with oidc_login.client(getattr(request.app.state, "oidc_transport", None)) as http:
        found = await oidc_login.probe(probe_settings, http)
    return SsoTestResult(reachable=found.reachable, ms=found.ms, error=found.error)
