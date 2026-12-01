"""Aanmelden op het dashboard: via Authentik (AUTH_MODE=oidc) of een lokaal account.

Met AUTH_MODE=geen geeft `GET /auth/me` gewoon de beheerder terug en weigeren de andere
calls (er is dan niets om aan te melden). Met AUTH_MODE=oidc blijven de lokale accounts
gewoon werken naast Authentik (SSO is een toevoeging, ook als Authentik plat ligt).
"""

import hmac
import io
from datetime import datetime
from typing import Literal

import segno
from fastapi import APIRouter, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import select

from cssthema.api.deps import AppSettings, DbSession, SessionUser, client_ip, get_session_user
from cssthema.api.errors import ProblemError
from cssthema.db.models import AuditLog, User
from cssthema.domain.auth import oidc, session_token
from cssthema.logging import get_logger
from cssthema.repositories import users as user_repo
from cssthema.services import accounts, oidc_login

Mode = Literal["geen", "lokaal", "oidc"]

router = APIRouter(prefix="/auth", tags=["auth"])
log = get_logger(__name__)


class AuthUser(BaseModel):
    email: str | None
    display_name: str
    role: str


class AuthState(BaseModel):
    mode: Mode
    user: AuthUser | None
    must_change_password: bool = False
    mfa_setup_required: bool = False


class LoginRequest(BaseModel):
    email: str = Field(max_length=320)
    password: str = Field(max_length=256)
    code: str | None = Field(default=None, max_length=16)


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=256)
    new_password: str = Field(max_length=256)


class MfaStart(BaseModel):
    secret: str
    otpauth_uri: str
    qr_svg: str


class MfaConfirm(BaseModel):
    code: str = Field(max_length=16)


def _state(mode: Mode, user: User | None) -> AuthState:
    if user is None:
        return AuthState(mode=mode, user=None)
    local = mode != "geen" and accounts.is_local(user)
    return AuthState(
        mode=mode,
        user=AuthUser(email=user.email, display_name=user.display_name, role=user.role.value),
        must_change_password=local and user.must_change_password,
        mfa_setup_required=local and accounts.needs_mfa_setup(user),
    )


def _require_local(settings: AppSettings) -> None:
    if not settings.login_required:
        raise ProblemError(
            409,
            "auth_disabled",
            "Aanmelden staat uit",
            detail="AUTH_MODE is niet `lokaal` of `oidc`.",
        )


def _set_cookie(request: Request, response: Response, settings: AppSettings, user: User) -> None:
    ttl = settings.session_hours * 3600
    token = session_token.issue(
        settings.secret_key.get_secret_value(), user.id, user.session_version, ttl
    )
    response.set_cookie(
        session_token.COOKIE_NAME,
        token,
        max_age=ttl,
        path="/",
        httponly=True,
        samesite="strict",
        # Op het LAN opent hij het dashboard over gewoon http; dan kan Secure niet.
        secure=request.url.scheme == "https",
    )


@router.get("/me", response_model=AuthState, operation_id="auth_me")
async def me(request: Request, session: DbSession, settings: AppSettings) -> AuthState:
    """Wie is aangemeld (`user: null` als niemand), en wat moet nog ingesteld worden."""
    if not settings.login_required:
        return _state("geen", await user_repo.get_user(session, user_repo.DEV_USER_ID))
    try:
        user = await get_session_user(request, session, settings)
    except ProblemError:
        return _state(settings.auth_mode, None)
    return _state(settings.auth_mode, user)


class OwnLogin(BaseModel):
    at: datetime
    action: str = Field(
        description="`account.login`, `account.oidc_login`, `account.login_denied`, "
        "`account.oidc_denied` of `account.logout_everywhere`."
    )
    ip: str | None


LOGIN_ACTIONS = (
    "account.login",
    "account.oidc_login",
    "account.login_denied",
    "account.oidc_denied",
    "account.logout_everywhere",
)


@router.get("/logins", response_model=list[OwnLogin], operation_id="auth_logins")
async def recent_logins(session: DbSession, user: SessionUser) -> list[OwnLogin]:
    """De laatste 10 aanmeldingen (en geweigerde pogingen) van je eigen account (R5-4)."""
    rows = await session.scalars(
        select(AuditLog)
        .where(
            AuditLog.entity_type == "user",
            AuditLog.entity_id == user.id,
            AuditLog.action.in_(LOGIN_ACTIONS),
        )
        .order_by(AuditLog.id.desc())
        .limit(10)
    )
    return [
        OwnLogin(at=row.at, action=row.action, ip=str(row.ip) if row.ip else None) for row in rows
    ]


@router.post("/login", response_model=AuthState, operation_id="auth_login")
async def login(
    body: LoginRequest,
    request: Request,
    response: Response,
    session: DbSession,
    settings: AppSettings,
) -> AuthState:
    """Wachtwoord en, als MFA ingesteld is, de code. Zonder code: 401 `mfa_required`."""
    _require_local(settings)
    user = await accounts.authenticate(
        session, body.email, body.password, body.code, ip=client_ip(request)
    )
    _set_cookie(request, response, settings, user)
    return _state(settings.auth_mode, user)


class LogoutResult(BaseModel):
    redirect_to: str | None = Field(
        default=None,
        description="Stuur de browser hierheen om ook bij Authentik af te melden (R3-6), of null.",
    )


@router.post("/logout", response_model=LogoutResult, operation_id="auth_logout")
async def logout(
    request: Request, response: Response, session: DbSession, settings: AppSettings
) -> LogoutResult:
    return await _logout(request, response, session, settings)


@router.post(
    "/logout-everywhere", response_model=LogoutResult, operation_id="auth_logout_everywhere"
)
async def logout_everywhere(
    request: Request,
    response: Response,
    session: DbSession,
    settings: AppSettings,
    user: SessionUser,
) -> LogoutResult:
    """Meldt dit account overal af: elke cookie (andere browsers, toestellen) wordt ongeldig."""
    if not settings.login_required:
        raise ProblemError(
            409, "login_not_required", "Aanmelden staat uit (AUTH_MODE=geen): er zijn geen sessies."
        )
    redirect_to = await _provider_logout(request, settings, user)
    await accounts.logout_everywhere(session, user, ip=client_ip(request))
    response.delete_cookie(session_token.COOKIE_NAME, path="/")
    return LogoutResult(redirect_to=redirect_to)


async def _provider_logout(
    request: Request, settings: AppSettings, user: User | None
) -> str | None:
    """De afmeld-URL van Authentik (R3-6) voor een OIDC-gebruiker, anders None."""
    if not (settings.auth_mode == "oidc" and settings.oidc_logout_at_provider):
        return None
    if user is None or not user.oidc_subject.startswith(oidc.SUBJECT_PREFIX):
        return None
    transport = getattr(request.app.state, "oidc_transport", None)
    async with oidc_login.client(transport) as http:
        return await oidc_login.logout_url(settings, http)


async def _logout(
    request: Request, response: Response, session: DbSession, settings: AppSettings
) -> LogoutResult:
    user: User | None = None
    if settings.auth_mode == "oidc" and settings.oidc_logout_at_provider:
        try:
            user = await get_session_user(request, session, settings)
        except ProblemError:
            user = None
    redirect_to = await _provider_logout(request, settings, user)
    response.delete_cookie(session_token.COOKIE_NAME, path="/")
    return LogoutResult(redirect_to=redirect_to)


@router.post("/password", response_model=AuthState, operation_id="auth_password")
async def change_password(
    body: PasswordChange,
    request: Request,
    response: Response,
    session: DbSession,
    settings: AppSettings,
    user: SessionUser,
) -> AuthState:
    """Nieuw wachtwoord; meldt andere sessies af en geeft deze een nieuwe cookie."""
    _require_local(settings)
    await accounts.change_password(
        session, user, body.current_password, body.new_password, ip=client_ip(request)
    )
    _set_cookie(request, response, settings, user)
    return _state(settings.auth_mode, user)


@router.post("/mfa/start", response_model=MfaStart, operation_id="auth_mfa_start")
async def mfa_start(session: DbSession, settings: AppSettings, user: SessionUser) -> MfaStart:
    """Nieuw TOTP-geheim met QR-code; geldt pas na `/auth/mfa/confirm` met een juiste code."""
    _require_local(settings)
    setup = await accounts.start_mfa(session, user)
    buffer = io.BytesIO()
    segno.make(setup.uri, error="m").save(
        buffer, kind="svg", scale=5, border=2, dark="#000", light="#fff", xmldecl=False
    )
    return MfaStart(
        secret=setup.secret, otpauth_uri=setup.uri, qr_svg=buffer.getvalue().decode("utf-8")
    )


@router.post("/mfa/confirm", response_model=AuthState, operation_id="auth_mfa_confirm")
async def mfa_confirm(
    body: MfaConfirm, request: Request, session: DbSession, settings: AppSettings, user: SessionUser
) -> AuthState:
    _require_local(settings)
    await accounts.confirm_mfa(session, user, body.code, ip=client_ip(request))
    return _state(settings.auth_mode, user)


# --- Authentik (OIDC) -----------------------------------------------------------------------

_FLOW_PATH = "/api/v1/auth/oidc"


def _back_to_login(code: str) -> RedirectResponse:
    """Terug naar het dashboard; de loginpagina toont de fout (`?oidc_fout=<code>`)."""
    response = RedirectResponse(f"/?oidc_fout={code}", status_code=303)
    response.delete_cookie(oidc.FLOW_COOKIE, path=_FLOW_PATH)
    return response


def _redirect_uri(request: Request, settings: AppSettings) -> str:
    return settings.oidc_redirect_uri or str(request.url_for("auth_oidc_callback"))


@router.get(
    "/oidc/start",
    status_code=303,
    response_class=RedirectResponse,
    operation_id="auth_oidc_start",
    summary="Naar Authentik om aan te melden (authorization code + PKCE)",
)
async def oidc_start(request: Request, settings: AppSettings) -> RedirectResponse:
    if settings.auth_mode != "oidc":
        return _back_to_login("uit")
    state, verifier = oidc.new_state(), oidc.new_verifier()
    redirect_uri = _redirect_uri(request, settings)
    transport = getattr(request.app.state, "oidc_transport", None)
    try:
        async with oidc_login.client(transport) as http:
            found = await oidc_login.provider(settings, http)
    except oidc_login.OidcError as exc:
        log.warning("oidc_start_failed", code=exc.code, reason=str(exc))
        return _back_to_login(exc.code)
    response = RedirectResponse(
        oidc_login.authorization_url(settings, found, state, verifier, redirect_uri),
        status_code=303,
    )
    response.set_cookie(
        oidc.FLOW_COOKIE,
        oidc.issue_flow(settings.secret_key.get_secret_value(), state, verifier, redirect_uri),
        max_age=oidc.FLOW_TTL_SECONDS,
        path=_FLOW_PATH,
        httponly=True,
        # Lax: Authentik stuurt de browser met een gewone GET terug, vanaf een andere site.
        samesite="lax",
        secure=request.url.scheme == "https",
    )
    return response


@router.get(
    "/oidc/callback",
    name="auth_oidc_callback",
    status_code=303,
    response_class=RedirectResponse,
    operation_id="auth_oidc_callback",
    summary="Terugkeer van Authentik: code inruilen, aanmelden en naar het dashboard",
)
async def oidc_callback(
    request: Request,
    session: DbSession,
    settings: AppSettings,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
) -> RedirectResponse:
    if settings.auth_mode != "oidc":
        return _back_to_login("uit")
    if error:
        # bv. access_denied: de gebruiker mag de applicatie niet openen in Authentik.
        log.info("oidc_provider_error", error=error[:100])
        return _back_to_login("geweigerd")
    flow = oidc.read_flow(
        settings.secret_key.get_secret_value(), request.cookies.get(oidc.FLOW_COOKIE)
    )
    if flow is None or not state or not code or not hmac.compare_digest(flow.state, state):
        return _back_to_login("verlopen")
    transport = getattr(request.app.state, "oidc_transport", None)
    try:
        async with oidc_login.client(transport) as http:
            claims = await oidc_login.fetch_claims(settings, http, code, flow)
        user = await oidc_login.login(session, settings, claims, ip=client_ip(request))
    except oidc_login.OidcError as exc:
        log.warning("oidc_login_failed", code=exc.code, reason=str(exc))
        return _back_to_login(exc.code)
    response = RedirectResponse("/", status_code=303)
    response.delete_cookie(oidc.FLOW_COOKIE, path=_FLOW_PATH)
    _set_cookie(request, response, settings, user)
    return response
