"""Aanmelden via Authentik (OIDC, authorization code + PKCE) voor AUTH_MODE=oidc.

Verloop: `/auth/oidc/start` stuurt de browser naar Authentik met state + code_challenge;
Authentik stuurt hem terug naar `/auth/oidc/callback` met een code. Die ruilt cssthema zelf
(server naar server, met client secret en code_verifier) in voor een access token, en daarmee
haalt het de gebruiker op bij het userinfo-endpoint (sub, e-mail, naam, groepen).

Het id_token gebruiken we niet: de gegevens komen rechtstreeks van Authentik over TLS, met
het client secret (OIDC Core § 3.1.3.7), dus een JWT-bibliotheek is niet nodig.
"""

import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode

import httpx
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from cssthema.config import Settings
from cssthema.db.models import AuditLog, User
from cssthema.domain.auth import oidc

DISCOVERY_TTL = 3600
TIMEOUT = httpx.Timeout(10.0)


class OidcError(Exception):
    """Mislukte aanmelding; `code` gaat naar de loginpagina (`?oidc_fout=<code>`)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class Provider:
    authorization_endpoint: str
    token_endpoint: str
    userinfo_endpoint: str
    end_session_endpoint: str | None = None


_cache: dict[str, tuple[float, Provider]] = {}


def client(transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=TIMEOUT, transport=transport, follow_redirects=False)


async def provider(settings: Settings, http: httpx.AsyncClient) -> Provider:
    """De endpoints uit `<issuer>/.well-known/openid-configuration` (een uur bewaard)."""
    issuer = settings.oidc_issuer.rstrip("/")
    cached = _cache.get(issuer)
    if cached and cached[0] > time.monotonic():
        return cached[1]
    try:
        response = await http.get(f"{issuer}/.well-known/openid-configuration")
        response.raise_for_status()
        data = response.json()
        found = Provider(
            authorization_endpoint=str(data["authorization_endpoint"]),
            token_endpoint=str(data["token_endpoint"]),
            userinfo_endpoint=str(data["userinfo_endpoint"]),
            end_session_endpoint=str(data["end_session_endpoint"])
            if data.get("end_session_endpoint")
            else None,
        )
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise OidcError(
            "provider_onbereikbaar", f"OIDC-configuratie van {issuer} niet leesbaar: {exc}"
        ) from exc
    _cache[issuer] = (time.monotonic() + DISCOVERY_TTL, found)
    return found


@dataclass(frozen=True)
class Probe:
    reachable: bool
    ms: int
    error: str | None = None


async def probe(settings: Settings, http: httpx.AsyncClient) -> Probe:
    """Is de provider nu bereikbaar? Haalt de discovery vers op, zonder cache (R15-3)."""
    issuer = settings.oidc_issuer.rstrip("/")
    started = time.monotonic()
    try:
        # Kort: de systeempagina mag niet lang hangen als Authentik plat ligt.
        response = await http.get(f"{issuer}/.well-known/openid-configuration", timeout=3.0)
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict) or "authorization_endpoint" not in data:
            raise ValueError("geen OpenID-configuratie")
    except (httpx.HTTPError, ValueError) as exc:
        ms = int((time.monotonic() - started) * 1000)
        return Probe(False, ms, str(exc)[:200] or exc.__class__.__name__)
    return Probe(True, int((time.monotonic() - started) * 1000))


async def logout_url(settings: Settings, http: httpx.AsyncClient) -> str | None:
    """Waar de browser na het afmelden heen moet om ook bij Authentik af te melden (R3-6).

    None als dat uit staat of de provider geen end-session-endpoint heeft. Mislukt de
    configuratie ophalen, dan ook None: afmelden bij cssthema mag daar nooit op wachten.
    """
    if not settings.sso_enabled or not settings.oidc_logout_at_provider:
        return None
    try:
        return (await provider(settings, http)).end_session_endpoint
    except OidcError:
        return None


def authorization_url(
    settings: Settings, found: Provider, state: str, verifier: str, redirect_uri: str
) -> str:
    query = urlencode(
        {
            "response_type": "code",
            "client_id": settings.oidc_client_id,
            "redirect_uri": redirect_uri,
            "scope": settings.oidc_scopes,
            "state": state,
            "code_challenge": oidc.challenge(verifier),
            "code_challenge_method": "S256",
        }
    )
    separator = "&" if "?" in found.authorization_endpoint else "?"
    return f"{found.authorization_endpoint}{separator}{query}"


async def fetch_claims(
    settings: Settings, http: httpx.AsyncClient, code: str, flow: oidc.Flow
) -> dict[str, Any]:
    """Code inruilen en de gebruiker ophalen bij het userinfo-endpoint."""
    found = await provider(settings, http)
    try:
        response = await http.post(
            found.token_endpoint,
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": flow.redirect_uri,
                "code_verifier": flow.verifier,
                "client_id": settings.oidc_client_id,
                "client_secret": settings.oidc_client_secret.get_secret_value(),
            },
            headers={"Accept": "application/json"},
        )
        if response.status_code != 200:
            raise OidcError(
                "token_geweigerd",
                f"Token-endpoint gaf {response.status_code}: {response.text[:300]}",
            )
        token = response.json().get("access_token")
        if not isinstance(token, str) or not token:
            raise OidcError("token_geweigerd", "Geen access_token in het antwoord")
        info = await http.get(found.userinfo_endpoint, headers={"Authorization": f"Bearer {token}"})
        info.raise_for_status()
        claims = info.json()
    except httpx.HTTPError as exc:
        raise OidcError("provider_onbereikbaar", f"Authentik niet bereikbaar: {exc}") from exc
    except ValueError as exc:
        raise OidcError("token_geweigerd", f"Onleesbaar antwoord: {exc}") from exc
    if not isinstance(claims, dict) or not isinstance(claims.get("sub"), str) or not claims["sub"]:
        raise OidcError("token_geweigerd", "Userinfo zonder sub")
    return claims


async def login(
    session: AsyncSession, settings: Settings, claims: dict[str, Any], *, ip: str | None
) -> User:
    """Gebruiker aanmaken (alleen met OIDC_AUTO_CREATE) of bijwerken; rol uit de groepen.

    Bestaat er al een account met hetzelfde e-mailadres maar zonder deze Authentik-`sub`, dan
    weigert de login (`account_bestaat`): geen tweede account, en ook geen stille koppeling.
    """
    subject = oidc.SUBJECT_PREFIX + str(claims["sub"])
    groups = oidc.groups_from_claims(claims)
    role = oidc.role_for_groups(
        groups,
        admin=settings.oidc_admin_groups,
        editor=settings.oidc_editor_groups,
        viewer=settings.oidc_viewer_groups,
    )
    linked = await session.scalar(select(User).where(User.sso_subject == subject))
    if linked is not None:
        # Een lokaal account dat de gebruiker zelf koppelde (S4): rol, naam en e-mail blijven
        # zoals in cssthema ingesteld; Authentik is hier alleen een extra manier om binnen te komen.
        if not linked.is_active:
            raise OidcError("uitgeschakeld", f"Account {linked.display_name} is uitgeschakeld")
        linked.last_login_at = datetime.now(UTC)
        _audit(
            session, "account.oidc_login", linked, ip, {"role": linked.role.value, "linked": True}
        )
        await session.commit()
        return linked
    result = await session.execute(select(User).where(User.oidc_subject == subject))
    user = result.scalar_one_or_none()
    email = claims.get("email") if isinstance(claims.get("email"), str) else None
    name = next(
        (
            str(claims[key])
            for key in ("name", "preferred_username", "email")
            if isinstance(claims.get(key), str) and claims[key]
        ),
        str(claims["sub"]),
    )[:120]
    created = user is None
    if user is None:
        existing = await _user_with_email(session, email)
        if existing is not None:
            # SSO is een toevoeging, geen omzetting: nooit stil een tweede account maken voor
            # iemand die al bestaat, en ook nooit automatisch koppelen (SSO-principe, S1).
            _audit(
                session,
                "account.oidc_denied",
                existing,
                ip,
                {"sub": subject, "reden": "account_bestaat"},
            )
            await session.commit()
            raise OidcError(
                "account_bestaat",
                f"Er bestaat al een account met {email}; Authentik maakt er geen tweede bij",
            )
        if not settings.oidc_auto_create:
            # Standaard maakt Authentik geen accounts (SSO-principe): een admin maakt het account
            # en de gebruiker koppelt Authentik zelf, na wachtwoord + MFA.
            _audit(
                session,
                "account.oidc_denied",
                None,
                ip,
                {"sub": subject, "reden": "geen_account", "email": email},
            )
            await session.commit()
            raise OidcError("geen_account", f"Geen cssthema-account gekoppeld aan {name}")
        if role is None:
            _audit(session, "account.oidc_denied", None, ip, {"sub": subject, "groups": groups})
            await session.commit()
            raise OidcError("geen_rol", f"{name} zit in geen enkele cssthema-groep")
        user = User(
            oidc_subject=subject,
            email=email,
            display_name=name,
            role=role,
            role_override=False,
            is_active=True,
            session_version=0,
            failed_logins=0,
        )
        session.add(user)
        await session.flush()
    else:
        if not user.is_active:
            raise OidcError("uitgeschakeld", f"Account {name} is uitgeschakeld")
        if not user.role_override:
            if role is None:
                _audit(session, "account.oidc_denied", user, ip, {"groups": groups})
                await session.commit()
                raise OidcError("geen_rol", f"{name} zit in geen enkele cssthema-groep meer")
            user.role = role
        user.email = email or user.email
        user.display_name = name
    user.last_login_at = datetime.now(UTC)
    _audit(
        session,
        "account.oidc_login",
        user,
        ip,
        {"role": user.role.value, "created": created, "groups": groups[:50]},
    )
    await session.commit()
    return user


async def link(
    session: AsyncSession, user: User, claims: dict[str, Any], *, ip: str | None
) -> None:
    """Het aangemelde account aan deze Authentik-gebruiker koppelen (S4, expliciet gevraagd).

    Weigert (`al_gekoppeld`) als die Authentik-gebruiker al bij een ander account hoort.
    """
    subject = oidc.SUBJECT_PREFIX + str(claims["sub"])
    other = await session.scalar(
        select(User).where(
            or_(User.sso_subject == subject, User.oidc_subject == subject), User.id != user.id
        )
    )
    if other is not None:
        _audit(session, "account.sso_denied", user, ip, {"sub": subject, "reden": "al_gekoppeld"})
        await session.commit()
        raise OidcError("al_gekoppeld", f"{subject} hoort al bij een ander account")
    user.sso_subject = subject
    _audit(session, "account.sso_linked", user, ip, {"sub": subject})
    await session.commit()


async def unlink(
    session: AsyncSession, user: User, *, ip: str | None, by: User | None = None
) -> None:
    """De koppeling met Authentik weghalen; lokaal aanmelden blijft zoals het was.

    Doet een admin het voor een ander (`by`, R16-5), dan staat die als actor in het logboek en
    worden de sessies van het account ongeldig: wie via Authentik binnen was, moet opnieuw
    aanmelden.
    """
    previous = user.sso_subject
    user.sso_subject = None
    if by is None or by.id == user.id:
        _audit(session, "account.sso_unlinked", user, ip, {"sub": previous})
    else:
        user.session_version = (user.session_version or 0) + 1
        session.add(
            AuditLog(
                actor_user_id=by.id,
                action="account.sso_unlinked",
                entity_type="user",
                entity_id=user.id,
                ip=ip,
                changes={"sub": previous, "door": "admin"},
            )
        )
    await session.commit()


async def _user_with_email(session: AsyncSession, email: str | None) -> User | None:
    """Een bestaand account met dit e-mailadres (hoofdletterongevoelig), of None."""
    if not email or not email.strip():
        return None
    result = await session.execute(
        select(User).where(func.lower(User.email) == email.strip().lower()).limit(1)
    )
    return result.scalar_one_or_none()


def _audit(
    session: AsyncSession, action: str, user: User | None, ip: str | None, changes: dict[str, Any]
) -> None:
    session.add(
        AuditLog(
            actor_user_id=user.id if user else None,
            action=action,
            entity_type="user",
            entity_id=user.id if user else None,
            ip=ip,
            changes=changes,
        )
    )
