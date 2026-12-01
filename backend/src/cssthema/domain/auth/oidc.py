"""OIDC-aanmelding (authorization code + PKCE): de pure delen, zonder netwerk of database.

- PKCE (RFC 7636, S256) en een willekeurige `state`.
- De *flow-cookie*: state en code_verifier tussen het vertrek naar Authentik en de terugkeer,
  ondertekend met SECRET_KEY (HMAC-SHA256) en maar enkele minuten geldig.
- Rollen uit groepen: de hoogste rol waarvoor de gebruiker in een groep zit, anders geen.
"""

import base64
import hashlib
import hmac
import json
import secrets
import time
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from cssthema.db.models.enums import UserRole

FLOW_COOKIE = "cssthema_oidc"
FLOW_TTL_SECONDS = 600
SUBJECT_PREFIX = "oidc:"
_PURPOSE = b"cssthema-oidc-flow|"


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def new_verifier() -> str:
    """code_verifier: 43 tekens uit [A-Za-z0-9-_] (32 willekeurige bytes)."""
    return _b64(secrets.token_bytes(32))


def challenge(verifier: str) -> str:
    """code_challenge voor method S256."""
    return _b64(hashlib.sha256(verifier.encode("ascii")).digest())


def new_state() -> str:
    return _b64(secrets.token_bytes(24))


@dataclass(frozen=True)
class Flow:
    state: str
    verifier: str
    redirect_uri: str
    expires_at: int
    # Koppelen (S4): het account dat de flow startte; de callback koppelt alleen dat account.
    link_user: str | None = None
    # Waarvoor de flow dient naast aanmelden: "koppel" (S4) of "lokaal" (verse bevestiging, S5).
    purpose: str | None = None


def _sign(secret: str, payload: str) -> str:
    return _b64(hmac.new(secret.encode(), _PURPOSE + payload.encode(), hashlib.sha256).digest())


def issue_flow(
    secret: str,
    state: str,
    verifier: str,
    redirect_uri: str,
    link_user: str | None = None,
    purpose: str | None = None,
) -> str:
    data: dict[str, object] = {
        "s": state,
        "v": verifier,
        "r": redirect_uri,
        "e": int(time.time()) + FLOW_TTL_SECONDS,
    }
    if link_user is not None:
        data["l"] = link_user
    if purpose is not None:
        data["p"] = purpose
    body = json.dumps(data, separators=(",", ":"))
    payload = _b64(body.encode())
    return f"{payload}.{_sign(secret, payload)}"


def read_flow(secret: str, token: str | None, now: float | None = None) -> Flow | None:
    if not token or len(token) > 2048:
        return None
    payload, _, signature = token.rpartition(".")
    if not payload or not hmac.compare_digest(_sign(secret, payload), signature):
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        link = data.get("l")
        purpose = data.get("p")
        flow = Flow(
            str(data["s"]),
            str(data["v"]),
            str(data["r"]),
            int(data["e"]),
            str(link) if link is not None else None,
            str(purpose) if purpose is not None else None,
        )
    except (ValueError, KeyError, TypeError):
        return None
    if flow.expires_at < (time.time() if now is None else now):
        return None
    return flow


def role_for_groups(
    groups: Iterable[str],
    *,
    admin: Sequence[str],
    editor: Sequence[str],
    viewer: Sequence[str],
) -> UserRole | None:
    """De hoogste rol waarvoor de gebruiker in een groep zit; None = geen toegang.

    Groepsnamen vergelijken zonder hoofdlettergevoeligheid (Authentik toont ze zoals getypt).
    """
    have = {group.strip().casefold() for group in groups if isinstance(group, str)}
    for role, wanted in (
        (UserRole.ADMIN, admin),
        (UserRole.EDITOR, editor),
        (UserRole.VIEWER, viewer),
    ):
        if have & {group.casefold() for group in wanted}:
            return role
    return None


def groups_from_claims(claims: dict[str, object]) -> list[str]:
    """`groups` uit de userinfo: een lijst namen (Authentik), soms één string."""
    raw = claims.get("groups")
    if isinstance(raw, str):
        return [raw]
    if isinstance(raw, list):
        return [item for item in raw if isinstance(item, str)]
    return []


# --- Verse bevestiging via Authentik (S5) ------------------------------------------------------

FRESH_COOKIE = "cssthema_vers"
FRESH_TTL_SECONDS = 600
_FRESH_PURPOSE = b"cssthema-oidc-fresh|"


def issue_fresh(secret: str, user_id: str, now: float | None = None) -> str:
    """Bewijs dat `user_id` zich zonet opnieuw bij Authentik aanmeldde (10 minuten geldig)."""
    expires = int((time.time() if now is None else now) + FRESH_TTL_SECONDS)
    payload = _b64(f"{user_id}|{expires}".encode())
    signature = _b64(
        hmac.new(secret.encode(), _FRESH_PURPOSE + payload.encode(), hashlib.sha256).digest()
    )
    return f"{payload}.{signature}"


def read_fresh(secret: str, token: str | None, now: float | None = None) -> str | None:
    """Het user-id uit een geldig, niet verlopen bewijs; anders None."""
    if not token or len(token) > 512:
        return None
    payload, _, signature = token.rpartition(".")
    expected = _b64(
        hmac.new(secret.encode(), _FRESH_PURPOSE + payload.encode(), hashlib.sha256).digest()
    )
    if not payload or not hmac.compare_digest(expected, signature):
        return None
    try:
        user_id, _, expires = (
            base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)).decode().partition("|")
        )
        if int(expires) < (time.time() if now is None else now):
            return None
    except (ValueError, UnicodeDecodeError):
        return None
    return user_id or None
