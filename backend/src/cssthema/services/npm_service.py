"""Proxy hosts ophalen uit Nginx Proxy Manager (stappenplan D4), voor de pagina Hosts.

Inloggen gebeurt per verzoek met het e-mailadres, wachtwoord en (als NPM 2FA vraagt) de code
uit de authenticator-app. cssthema bewaart niets daarvan: geen wachtwoord, geen token, ook niet
in de audit-log of de logs. Alleen lezen: dit verandert niets in NPM.
"""

from typing import Any
from urllib.parse import urlsplit

import httpx

from cssthema.domain import npm_hosts as domain
from cssthema.logging import get_logger
from cssthema.schemas import hosts as schemas
from cssthema.services import audit
from cssthema.services.context import ServiceContext
from cssthema.services.errors import ServiceError

log = get_logger(__name__)

TIMEOUT = httpx.Timeout(10.0, connect=5.0)
MAX_BYTES = 5 * 1024 * 1024
# Alleen voor tests (httpx.MockTransport); None = het echte netwerk.
transport: httpx.AsyncBaseTransport | None = None


class NpmError(ServiceError):
    status, code = 502, "npm_unavailable"


class NpmLoginError(ServiceError):
    # 422, geen 401: een 401 betekent in het dashboard "je sessie is verlopen".
    status, code = 422, "npm_login_failed"


def _base(raw: str) -> str:
    parts = urlsplit(raw.strip())
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise NpmError(
            "Ongeldig NPM-adres",
            detail="Geef het adres van de beheerpagina van NPM, bv. http://192.168.1.10:81",
        )
    if parts.username or parts.password:
        raise NpmError(
            "Ongeldig NPM-adres", detail="Zet geen gebruiker of wachtwoord in het adres."
        )
    return f"{parts.scheme}://{parts.netloc}"


async def _json(response: httpx.Response) -> Any:
    if len(response.content) > MAX_BYTES:
        raise NpmError("Antwoord van NPM te groot")
    try:
        return response.json()
    except ValueError as exc:
        raise NpmError(
            "NPM gaf geen JSON terug",
            detail="Klopt het adres? Het moet de beheerpagina van NPM zijn (meestal poort 81).",
        ) from exc


async def fetch(ctx: ServiceContext, data: schemas.NpmFetchRequest) -> schemas.NpmFetchResult:
    base = _base(data.base_url)
    try:
        async with httpx.AsyncClient(
            timeout=TIMEOUT, follow_redirects=False, transport=transport
        ) as http:
            if data.challenge_token and data.code:
                login = await http.post(
                    f"{base}/api/tokens/2fa",
                    json={"challenge_token": data.challenge_token, "code": data.code.strip()},
                )
            else:
                login = await http.post(
                    f"{base}/api/tokens",
                    json={"identity": data.identity, "secret": data.secret},
                )
            if login.status_code in (400, 401, 403):
                raise NpmLoginError(
                    "Inloggen bij NPM mislukt",
                    detail="Klopt het e-mailadres, het wachtwoord of de code?",
                )
            if login.status_code >= 400:
                raise NpmError("NPM weigerde", detail=f"HTTP {login.status_code} van NPM.")
            token_data = await _json(login)
            if isinstance(token_data, dict) and token_data.get("requires_2fa"):
                return schemas.NpmFetchResult(
                    requires_2fa=True,
                    challenge_token=str(token_data.get("challenge_token") or ""),
                    hosts=[],
                )
            token = token_data.get("token") if isinstance(token_data, dict) else None
            if not token:
                raise NpmError("NPM gaf geen token terug")
            listing = await http.get(
                f"{base}/api/nginx/proxy-hosts",
                headers={"Authorization": f"Bearer {token}"},
            )
            if listing.status_code >= 400:
                raise NpmError("Proxy hosts ophalen mislukt", detail=f"HTTP {listing.status_code}.")
            hosts = domain.parse_hosts(await _json(listing))
    except httpx.HTTPError as exc:
        log.info("npm_unreachable", base=base, error=type(exc).__name__)
        raise NpmError(
            "NPM niet bereikbaar",
            detail=f"Geen antwoord van {base}. Gebruik het adres van de beheerpagina (poort 81).",
        ) from exc

    excluded = ctx.settings.never_inject_hosts
    audit.record(
        ctx,
        "host.npm_fetch",
        entity_type="host",
        entity_id=None,
        changes={"npm": base, "proxy_hosts": len(hosts)},
    )
    await ctx.session.commit()
    return schemas.NpmFetchResult(
        requires_2fa=False,
        challenge_token=None,
        hosts=[
            schemas.NpmProxyHost(
                id=h.id,
                hostnames=list(h.hostnames),
                enabled=h.enabled,
                forward=h.forward,
                rule=h.rule,
                excluded=any(name in excluded for name in h.hostnames),
            )
            for h in hosts
        ],
    )
