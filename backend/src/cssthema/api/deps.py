"""Gedeelde FastAPI-dependencies: databasesessie, gebruiker, servicecontext en If-Match."""

import ipaddress
from collections.abc import AsyncIterator
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Depends, Header, Request
from sqlalchemy.ext.asyncio import AsyncSession

from cssthema.api.errors import ProblemError
from cssthema.config import Settings
from cssthema.db.models import User
from cssthema.db.models.enums import UserRole
from cssthema.domain.auth import api_keys as api_keys_domain
from cssthema.domain.auth import oidc, session_token
from cssthema.repositories import users as user_repo
from cssthema.services import accounts, sso_settings
from cssthema.services import api_keys as api_key_service
from cssthema.services.context import Actor, ServiceContext
from cssthema.services.errors import PreconditionRequiredError
from cssthema.services.locking import LockExpectation

MAX_USER_AGENT = 512


async def get_db(request: Request) -> AsyncIterator[AsyncSession]:
    async with request.app.state.sessionmaker() as session:
        yield session


DbSession = Annotated[AsyncSession, Depends(get_db)]


async def get_app_settings(request: Request, session: DbSession) -> Settings:
    """De instellingen, met Authentik uit Beheer erbij als de env er geen heeft (sso_settings)."""
    settings: Settings = request.app.state.settings
    return await sso_settings.effective(session, settings)


AppSettings = Annotated[Settings, Depends(get_app_settings)]


def get_env_settings(request: Request) -> Settings:
    """Alleen de env, zonder databank: voor checks die niets met Authentik te maken hebben."""
    settings: Settings = request.app.state.settings
    return settings


EnvSettings = Annotated[Settings, Depends(get_env_settings)]


async def get_session_user(request: Request, session: DbSession, settings: AppSettings) -> User:
    """De aangemelde gebruiker, ook als die nog een wachtwoord of MFA moet instellen.

    AUTH_MODE=geen: geen login, elke request is de geseede ontwikkelgebruiker (admin).
    AUTH_MODE=lokaal: de gebruiker uit de sessiecookie (services/accounts.py).
    AUTH_MODE=oidc: idem, een Authentik-gebruiker of een lokaal account (beide altijd).
    Met `Authorization: Bearer ct_…` (elke modus): de eigenaar van die API-key.
    """
    authorization = request.headers.get("authorization")
    if authorization:
        return await _api_key_user(request, session, authorization)
    if settings.login_required:
        claims = session_token.read(
            settings.secret_key.get_secret_value(), request.cookies.get(session_token.COOKIE_NAME)
        )
        user = await user_repo.get_user(session, claims.user_id) if claims else None
        if (
            claims is None
            or user is None
            or not user.is_active
            or user.session_version != claims.version
            or not _may_log_in(user, settings)
        ):
            raise ProblemError(
                401, "unauthenticated", "Niet aangemeld", detail="Meld je aan op het dashboard."
            )
        return user
    user = await user_repo.get_user(session, user_repo.DEV_USER_ID)
    if user is None or not user.is_active:
        raise ProblemError(
            401,
            "unauthenticated",
            "Niet aangemeld",
            detail="De ontwikkelgebruiker ontbreekt; draai eerst `alembic upgrade head`.",
        )
    return user


async def _api_key_user(request: Request, session: AsyncSession, authorization: str) -> User:
    scheme, _, token = authorization.partition(" ")
    found = (
        await api_key_service.authenticate(session, token) if scheme.lower() == "bearer" else None
    )
    if found is None:
        raise ProblemError(
            401,
            "invalid_api_key",
            "Ongeldige API-key",
            detail="De key bestaat niet, is ingetrokken of verlopen.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    key, user = found
    request.state.api_key_id = key.id
    request.state.api_key_scopes = list(key.scopes)
    return user


def api_key_scopes(request: Request) -> list[str] | None:
    """Scopes van de API-key van deze request, of `None` als er geen key gebruikt werd."""
    return getattr(request.state, "api_key_scopes", None)


def _may_log_in(user: User, settings: Settings) -> bool:
    if accounts.is_local(user):
        return True
    return settings.sso_enabled and user.oidc_subject.startswith(oidc.SUBJECT_PREFIX)


SessionUser = Annotated[User, Depends(get_session_user)]


async def get_current_user(user: SessionUser, settings: AppSettings) -> User:
    """Aangemeld én klaar: een lokaal account koos een nieuw wachtwoord en stelde MFA in."""
    if settings.login_required and accounts.is_local(user) and accounts.setup_pending(user):
        raise ProblemError(
            403,
            "account_setup_required",
            "Account nog niet klaar",
            detail="Kies eerst een nieuw wachtwoord en stel MFA in.",
        )
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def require_login(request: Request, user: CurrentUser) -> None:
    """Op elke api-router behalve /auth: met AUTH_MODE lokaal of oidc alleen na aanmelden.

    Een Viewer mag alles bekijken maar niets wijzigen (rol uit de Authentik-groepen); een
    API-key zonder schrijf-scope ook niet.
    """
    scopes = api_key_scopes(request)
    if (
        scopes is not None
        and api_keys_domain.push_only(scopes)
        and not (request.method == "POST" and request.url.path == api_keys_domain.PUSH_PATH)
    ):
        raise ProblemError(
            403,
            "forbidden_scope",
            "Key mag alleen pagina's aanleveren",
            detail="Een key met alleen scope snapshots:push kan enkel POST "
            f"{api_keys_domain.PUSH_PATH} gebruiken.",
        )
    role = user.role if scopes is None else api_key_service.effective_role(user, scopes)
    if request.method not in SAFE_METHODS and role == UserRole.VIEWER:
        raise ProblemError(
            403,
            "forbidden_role",
            "Alleen lezen",
            detail="Je rol is Viewer: je kan kijken maar niets wijzigen. Vraag de beheerder om "
            "je in de editor- of admingroep te zetten.",
        )


SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS", "TRACE"})
# `none`: door de gebruiker zelf gestart (adresbalk, bladwijzer), geen andere pagina.
_OWN_SITES = frozenset({"same-origin", "none"})


def _netloc(url: str) -> str | None:
    """`https://css.example.be` → `css.example.be`; `null` of onzin → `None`."""
    try:
        parts = urlsplit(url.strip())
    except ValueError:
        return None
    return parts.netloc.lower() if parts.scheme and parts.netloc else None


def require_same_origin(request: Request, settings: EnvSettings) -> None:
    """Muterende requests alleen vanaf het dashboard zelf: CSRF-bescherming (docs/05 § 1).

    Fase 1 heeft geen login en dus geen CSRF-token: elke request is de admin. Een multipart-
    POST is voor de browser een *simple request* (geen preflight), dus zonder deze controle
    kan elke pagina die de beheerder opent, ook een andere app op hetzelfde domein (`same-site`, met
    de Authentik-cookie), een script vervangen dat daarna in elke app draait. Browsers sturen
    `Sec-Fetch-Site` (alleen naar https en localhost) en bij een POST altijd `Origin`; curl en
    scripts sturen geen van beide en mogen door (nginx laat schrijven alleen via de proxy toe).

    Een `Origin` moet altijd de eigen host zijn, ook bij `Sec-Fetch-Site: same-origin`: een app
    met een `location /alg-thema/` naar cssthema is voor de browser zelf de origin (SEC-3).
    """
    if request.method in SAFE_METHODS:
        return
    site = (request.headers.get("sec-fetch-site") or "").strip().lower()
    if site and site not in _OWN_SITES:
        raise _csrf_failed()
    origin = request.headers.get("origin")
    if origin is None:
        return
    # De host zoals de browser hem aansprak (Host), zoals hij in PUBLIC_BASE_URL staat, of een
    # van de DASHBOARD_HOST-namen (standaardpoort).
    host = request.headers.get("host", "").strip().lower()
    own = {_netloc(settings.public_base_url), host, *settings.dashboard_host}
    origin_netloc = _netloc(origin)
    if origin_netloc is None:
        raise _csrf_failed()
    if origin_netloc in own:
        return
    # Een proxy die alleen de poort in Host verandert (de Vite-devserver): de browser zegt
    # same-origin en de hostnaam klopt. Een andere app via /alg-thema/ heeft een andere naam.
    origin_host = _hostname(origin_netloc)
    if site == "same-origin" and origin_host is not None and origin_host == _hostname(host):
        return
    raise _csrf_failed()


def _hostname(netloc: str) -> str | None:
    """`css.example.be:8443` → `css.example.be`."""
    try:
        return urlsplit(f"//{netloc}").hostname
    except ValueError:
        return None


def _csrf_failed() -> ProblemError:
    return ProblemError(
        403,
        "csrf_failed",
        "Verzoek van een andere site geweigerd",
        detail=(
            "Wijzigingen kunnen alleen vanuit het dashboard zelf: dit verzoek kwam van een "
            "andere pagina (Origin of Sec-Fetch-Site)."
        ),
    )


def client_ip(request: Request) -> str | None:
    """IP van de client (uvicorn --proxy-headers zet het echte adres achter nginx)."""
    host = request.client.host if request.client else None
    if not host:
        return None
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        return None  # bv. "testclient": geen geldige waarde voor de INET-kolom


def get_service_context(
    request: Request, session: DbSession, user: CurrentUser, settings: AppSettings
) -> ServiceContext:
    user_agent = request.headers.get("user-agent")
    return ServiceContext(
        session=session,
        settings=settings,
        actor=Actor(
            user_id=user.id,
            display_name=user.display_name,
            ip=client_ip(request),
            user_agent=user_agent[:MAX_USER_AGENT] if user_agent else None,
            request_id=getattr(request.state, "request_id", None),
            api_key_id=getattr(request.state, "api_key_id", None),
        ),
        delivery=request.app.state.css_delivery,
    )


Ctx = Annotated[ServiceContext, Depends(get_service_context)]

_IF_MATCH_DESCRIPTION = 'ETag van de laatst gelezen toestand, bv. `"lv-12"` (docs/05 § 5.1).'


def require_if_match(
    if_match: Annotated[
        str | None,
        Header(
            alias="If-Match",
            description=_IF_MATCH_DESCRIPTION + " Verplicht; zonder: 428.",
        ),
    ] = None,
) -> LockExpectation:
    if if_match is None or not if_match.strip():
        raise PreconditionRequiredError(
            "If-Match ontbreekt",
            detail='Stuur de ETag van de laatst gelezen versie mee, bv. If-Match: "lv-12".',
        )
    return LockExpectation.from_if_match(if_match)


def optional_if_match(
    if_match: Annotated[
        str | None,
        Header(alias="If-Match", description=_IF_MATCH_DESCRIPTION + " Optioneel."),
    ] = None,
) -> LockExpectation | None:
    if if_match is None or not if_match.strip():
        return None
    return LockExpectation.from_if_match(if_match)


IfMatch = Annotated[LockExpectation, Depends(require_if_match)]
OptionalIfMatch = Annotated[LockExpectation | None, Depends(optional_if_match)]
