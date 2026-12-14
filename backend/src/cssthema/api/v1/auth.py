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
from cssthema.services import accounts, ntfy, oidc_login

Mode = Literal["geen", "lokaal", "oidc"]

router = APIRouter(prefix="/auth", tags=["auth"])
log = get_logger(__name__)


class AuthUser(BaseModel):
    email: str | None
    display_name: str
    role: str
    language: str | None = Field(
        default=None, description="Gekozen taal van het dashboard; null = standaardtaal."
    )


class AuthState(BaseModel):
    mode: Mode
    user: AuthUser | None
    must_change_password: bool = False
    mfa_setup_required: bool = False
    sso_available: bool = Field(
        default=False, description="Authentik staat aan als extra aanmeldweg (S4)."
    )
    sso_linked: bool = Field(
        default=False,
        description="Dit account kan via Authentik binnen (gekoppeld, of via Authentik ontstaan).",
    )
    local_login: bool = Field(
        default=False, description="Dit account heeft een lokaal wachtwoord (en MFA)."
    )


class IdentityConfirm(BaseModel):
    """Wachtwoord en MFA-code opnieuw, vóór koppelen of ontkoppelen (S4)."""

    password: str = Field(max_length=256)
    code: str | None = Field(default=None, max_length=16)


class SsoLinkStart(BaseModel):
    redirect_to: str = Field(description="Stuur de browser hierheen (Authentik).")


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


def _state(mode: Mode, user: User | None, *, sso: bool = False) -> AuthState:
    if user is None:
        return AuthState(mode=mode, user=None, sso_available=sso)
    local = mode != "geen" and accounts.is_local(user)
    return AuthState(
        mode=mode,
        user=AuthUser(
            email=user.email,
            display_name=user_repo.shown_name(user.id, user.display_name),
            role=user.role.value,
            language=user.language,
        ),
        must_change_password=local and user.must_change_password,
        mfa_setup_required=local and accounts.needs_mfa_setup(user),
        sso_available=sso,
        sso_linked=user.sso_subject is not None
        or user.oidc_subject.startswith(oidc.SUBJECT_PREFIX),
        local_login=local,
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
        return _state(settings.auth_mode, None, sso=settings.sso_enabled)
    return _state(settings.auth_mode, user, sso=settings.sso_enabled)


class OwnLogin(BaseModel):
    at: datetime
    action: str = Field(
        description="`account.login`, `account.oidc_login`, `account.login_denied`, "
        "`account.oidc_denied`, `account.logout_everywhere`, `account.sso_linked`, "
        "`account.sso_unlinked` of `account.sso_denied`."
    )
    ip: str | None


LOGIN_ACTIONS = (
    "account.login",
    "account.oidc_login",
    "account.login_denied",
    "account.oidc_denied",
    "account.logout_everywhere",
    "account.sso_linked",
    "account.sso_unlinked",
    "account.sso_denied",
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
    return _state(settings.auth_mode, user, sso=settings.sso_enabled)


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
    if not (settings.sso_enabled and settings.oidc_logout_at_provider):
        return None
    if user is None or not (
        user.oidc_subject.startswith(oidc.SUBJECT_PREFIX) or user.sso_subject is not None
    ):
        return None
    transport = getattr(request.app.state, "oidc_transport", None)
    async with oidc_login.client(transport) as http:
        return await oidc_login.logout_url(settings, http)


async def _logout(
    request: Request, response: Response, session: DbSession, settings: AppSettings
) -> LogoutResult:
    user: User | None = None
    if settings.sso_enabled and settings.oidc_logout_at_provider:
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
    return _state(settings.auth_mode, user, sso=settings.sso_enabled)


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
    return _state(settings.auth_mode, user, sso=settings.sso_enabled)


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
    if not settings.sso_enabled:
        return _back_to_login("uit")
    try:
        url, flow_cookie = await _begin_flow(request, settings, link_user=None)
    except oidc_login.OidcError as exc:
        log.warning("oidc_start_failed", code=exc.code, reason=str(exc))
        _sso_health(request, settings, exc)
        return _back_to_login(exc.code)
    response = RedirectResponse(url, status_code=303)
    _set_flow_cookie(request, response, flow_cookie)
    return response


async def _begin_flow(
    request: Request, settings: AppSettings, *, link_user: str | None, purpose: str | None = None
) -> tuple[str, str]:
    """Adres bij Authentik en de flow-cookie (state, PKCE en eventueel het te koppelen account)."""
    state, verifier = oidc.new_state(), oidc.new_verifier()
    redirect_uri = _redirect_uri(request, settings)
    transport = getattr(request.app.state, "oidc_transport", None)
    async with oidc_login.client(transport) as http:
        found = await oidc_login.provider(settings, http)
    cookie = oidc.issue_flow(
        settings.secret_key.get_secret_value(), state, verifier, redirect_uri, link_user, purpose
    )
    return oidc_login.authorization_url(settings, found, state, verifier, redirect_uri), cookie


def _sso_health(request: Request, settings: AppSettings, exc: Exception | None) -> None:
    """Plugin ntfy: de koppeling met Authentik faalt (onbereikbaar, client geweigerd), of werkt
    weer. Op de achtergrond; doet niets als de plugin uit staat."""
    maker = getattr(request.app.state, "sessionmaker", None)
    if maker is None:
        return
    if exc is None:
        ntfy.report_later(maker, settings, resolved=[ntfy.SSO_KEY])
    elif isinstance(exc, oidc_login.OidcError) and ntfy.sso_is_problem(exc.code, str(exc)):
        ntfy.report_later(maker, settings, problems=ntfy.sso_failed(exc.code))


def _set_flow_cookie(request: Request, response: Response, value: str) -> None:
    response.set_cookie(
        oidc.FLOW_COOKIE,
        value,
        max_age=oidc.FLOW_TTL_SECONDS,
        path=_FLOW_PATH,
        httponly=True,
        # Lax: Authentik stuurt de browser met een gewone GET terug, vanaf een andere site.
        samesite="lax",
        secure=request.url.scheme == "https",
    )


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
    if not settings.sso_enabled:
        return _back_to_login("uit")
    flow = oidc.read_flow(
        settings.secret_key.get_secret_value(), request.cookies.get(oidc.FLOW_COOKIE)
    )
    if error:
        # bv. access_denied: de gebruiker mag de applicatie niet openen in Authentik.
        log.info("oidc_provider_error", error=error[:100])
        if flow is not None and flow.link_user is not None:
            return _back_to_settings("sso_fout=geweigerd")
        return _back_to_login("geweigerd")
    if flow is None or not state or not code or not hmac.compare_digest(flow.state, state):
        return _back_to_login("verlopen")
    transport = getattr(request.app.state, "oidc_transport", None)
    if flow.link_user is not None and flow.purpose == "lokaal":
        return await _finish_fresh(request, session, settings, code, flow)
    if flow.link_user is not None:
        return await _finish_link(request, session, settings, code, flow)
    try:
        async with oidc_login.client(transport) as http:
            claims = await oidc_login.fetch_claims(settings, http, code, flow)
        _sso_health(request, settings, None)
        user = await oidc_login.login(session, settings, claims, ip=client_ip(request))
    except oidc_login.OidcError as exc:
        log.warning("oidc_login_failed", code=exc.code, reason=str(exc))
        _sso_health(request, settings, exc)
        return _back_to_login(exc.code)
    response = RedirectResponse("/", status_code=303)
    response.delete_cookie(oidc.FLOW_COOKIE, path=_FLOW_PATH)
    _set_cookie(request, response, settings, user)
    return response


# --- Authentik koppelen aan een lokaal account (SSO-principe, S4) ----------------------------


def _back_to_settings(query: str) -> RedirectResponse:
    response = RedirectResponse(f"/settings?{query}", status_code=303)
    response.delete_cookie(oidc.FLOW_COOKIE, path=_FLOW_PATH)
    return response


def _require_sso_for_local(settings: AppSettings, user: User) -> None:
    if not settings.sso_enabled:
        raise ProblemError(
            409,
            "sso_off",
            "Authentik staat uit",
            detail="Koppelen kan alleen als Authentik als aanmeldweg aanstaat.",
        )
    if not accounts.is_local(user):
        raise ProblemError(
            409,
            "not_local",
            "Geen lokaal account",
            detail="Dit account kwam via Authentik binnen en is er al mee verbonden.",
        )


@router.post("/sso/link", response_model=SsoLinkStart, operation_id="auth_sso_link")
async def sso_link(
    body: IdentityConfirm,
    request: Request,
    response: Response,
    session: DbSession,
    settings: AppSettings,
    user: SessionUser,
) -> SsoLinkStart:
    """Authentik aan je eigen (lokale) account koppelen: eerst wachtwoord en MFA-code, dan naar
    Authentik. Na de terugkeer hoort de Authentik-gebruiker bij dit account, nooit bij een ander.
    """
    _require_sso_for_local(settings, user)
    if user.sso_subject is not None:
        raise ProblemError(409, "already_linked", "Al gekoppeld", detail="Ontkoppel eerst.")
    await accounts.confirm_identity(session, user, body.password, body.code, ip=client_ip(request))
    await session.commit()
    try:
        url, flow_cookie = await _begin_flow(
            request, settings, link_user=str(user.id), purpose="koppel"
        )
    except oidc_login.OidcError as exc:
        _sso_health(request, settings, exc)
        raise ProblemError(
            502, "provider_unreachable", "Authentik niet bereikbaar", detail=str(exc)
        ) from exc
    _set_flow_cookie(request, response, flow_cookie)
    return SsoLinkStart(redirect_to=url)


@router.post("/sso/unlink", response_model=AuthState, operation_id="auth_sso_unlink")
async def sso_unlink(
    body: IdentityConfirm,
    request: Request,
    session: DbSession,
    settings: AppSettings,
    user: SessionUser,
) -> AuthState:
    """De koppeling met Authentik weghalen (na wachtwoord en MFA-code)."""
    if not accounts.is_local(user):
        raise ProblemError(
            409,
            "not_local",
            "Geen lokaal account",
            detail="Een account dat via Authentik ontstond kan niet ontkoppeld worden.",
        )
    if user.sso_subject is None:
        raise ProblemError(409, "not_linked", "Niet gekoppeld")
    await accounts.confirm_identity(session, user, body.password, body.code, ip=client_ip(request))
    await oidc_login.unlink(session, user, ip=client_ip(request))
    return _state(settings.auth_mode, user, sso=settings.sso_enabled)


async def _finish_link(
    request: Request, session: DbSession, settings: AppSettings, code: str, flow: oidc.Flow
) -> RedirectResponse:
    """Terug van Authentik na "koppelen": alleen het account dat de flow startte, en alleen als
    dat nog steeds aangemeld is in deze browser."""
    try:
        user = await get_session_user(request, session, settings)
    except ProblemError:
        return _back_to_settings("sso_fout=verlopen")
    if str(user.id) != flow.link_user or not accounts.is_local(user):
        return _back_to_settings("sso_fout=verlopen")
    transport = getattr(request.app.state, "oidc_transport", None)
    try:
        async with oidc_login.client(transport) as http:
            claims = await oidc_login.fetch_claims(settings, http, code, flow)
        _sso_health(request, settings, None)
        await oidc_login.link(session, user, claims, ip=client_ip(request))
    except oidc_login.OidcError as exc:
        log.warning("sso_link_failed", code=exc.code, reason=str(exc))
        _sso_health(request, settings, exc)
        return _back_to_settings(f"sso_fout={exc.code}")
    return _back_to_settings("sso=gekoppeld")


# --- Lokaal wachtwoord + MFA voor een Authentik-account (SSO-principe, S5) ---------------------

_AUTH_PATH = "/api/v1/auth"


class LocalEnable(BaseModel):
    new_password: str = Field(max_length=256)


@router.post("/sso/reauth", response_model=SsoLinkStart, operation_id="auth_sso_reauth")
async def sso_reauth(
    request: Request, response: Response, settings: AppSettings, user: SessionUser
) -> SsoLinkStart:
    """Eerst opnieuw aanmelden bij Authentik, dan mag een Authentik-account een eigen wachtwoord
    kiezen (S5). Na de terugkeer: `/settings?sso=bevestigd`."""
    if not settings.sso_enabled:
        raise ProblemError(409, "sso_off", "Authentik staat uit")
    if accounts.is_local(user):
        raise ProblemError(409, "already_local", "Dit account heeft al een lokaal wachtwoord")
    try:
        url, flow_cookie = await _begin_flow(
            request, settings, link_user=str(user.id), purpose="lokaal"
        )
    except oidc_login.OidcError as exc:
        _sso_health(request, settings, exc)
        raise ProblemError(
            502, "provider_unreachable", "Authentik niet bereikbaar", detail=str(exc)
        ) from exc
    _set_flow_cookie(request, response, flow_cookie)
    return SsoLinkStart(redirect_to=url)


async def _finish_fresh(
    request: Request, session: DbSession, settings: AppSettings, code: str, flow: oidc.Flow
) -> RedirectResponse:
    """Terug van Authentik na "opnieuw bevestigen": alleen voor hetzelfde account en dezelfde
    Authentik-gebruiker; dan 10 minuten lang een wachtwoord mogen kiezen."""
    try:
        user = await get_session_user(request, session, settings)
    except ProblemError:
        return _back_to_settings("sso_fout=verlopen")
    if str(user.id) != flow.link_user or accounts.is_local(user):
        return _back_to_settings("sso_fout=verlopen")
    transport = getattr(request.app.state, "oidc_transport", None)
    try:
        async with oidc_login.client(transport) as http:
            claims = await oidc_login.fetch_claims(settings, http, code, flow)
    except oidc_login.OidcError as exc:
        log.warning("sso_reauth_failed", code=exc.code, reason=str(exc))
        _sso_health(request, settings, exc)
        return _back_to_settings(f"sso_fout={exc.code}")
    _sso_health(request, settings, None)
    subject = oidc.SUBJECT_PREFIX + str(claims["sub"])
    if subject not in (user.oidc_subject, user.sso_subject):
        return _back_to_settings("sso_fout=ander_account")
    response = _back_to_settings("sso=bevestigd")
    response.set_cookie(
        oidc.FRESH_COOKIE,
        oidc.issue_fresh(settings.secret_key.get_secret_value(), str(user.id)),
        max_age=oidc.FRESH_TTL_SECONDS,
        path=_AUTH_PATH,
        httponly=True,
        samesite="strict",
        secure=request.url.scheme == "https",
    )
    return response


@router.post("/local/enable", response_model=AuthState, operation_id="auth_local_enable")
async def local_enable(
    body: LocalEnable,
    request: Request,
    response: Response,
    session: DbSession,
    settings: AppSettings,
    user: SessionUser,
) -> AuthState:
    """Een eigen wachtwoord voor een Authentik-account, binnen 10 minuten na een verse
    Authentik-aanmelding (`/auth/sso/reauth`). Daarna vraagt het dashboard meteen MFA in te
    stellen. Het account blijft aan Authentik gekoppeld."""
    fresh = oidc.read_fresh(
        settings.secret_key.get_secret_value(), request.cookies.get(oidc.FRESH_COOKIE)
    )
    if fresh != str(user.id):
        raise ProblemError(
            403,
            "reauth_required",
            "Eerst opnieuw bevestigen via Authentik",
            detail="Klik opnieuw op 'Lokaal wachtwoord instellen'.",
        )
    await accounts.enable_local_password(session, user, body.new_password, ip=client_ip(request))
    response.delete_cookie(oidc.FRESH_COOKIE, path=_AUTH_PATH)
    _set_cookie(request, response, settings, user)
    return _state(settings.auth_mode, user, sso=settings.sso_enabled)
