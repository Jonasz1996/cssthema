"""API-keys `ct_<prefix>_<geheim>` (docs/05 § 1): maken, ontleden en hashen, zonder I/O.

Alleen sha256(geheim) komt in de database; het geheim zelf ziet de gebruiker één keer.
"""

import hashlib
import hmac
import re
import secrets
from dataclasses import dataclass

from cssthema.db.models.enums import ApiKeyScope, UserRole

TOKEN_PREFIX = "ct_"  # noqa: S105 (vast voorvoegsel, geen geheim)
_TOKEN_RE = re.compile(r"^ct_([0-9a-f]{8})_([A-Za-z0-9_-]{32,64})$")

READ_SCOPES = frozenset({ApiKeyScope.THEMES_READ, ApiKeyScope.SERVICES_READ})
WRITE_SCOPES = frozenset(
    {
        ApiKeyScope.THEMES_WRITE,
        ApiKeyScope.THEMES_PUBLISH,
        ApiKeyScope.SERVICES_WRITE,
        ApiKeyScope.DISCOVERY_RUN,
        ApiKeyScope.AI_GENERATE,
        ApiKeyScope.SNAPSHOTS_PUSH,
    }
)
# Scopes die maar één endpoint openen: een key met alleen deze scopes kan niets anders.
PUSH_ONLY = frozenset({ApiKeyScope.SNAPSHOTS_PUSH})
PUSH_PATH = "/api/v1/agent-snapshots"


@dataclass(frozen=True, slots=True)
class NewKey:
    prefix: str
    secret: str
    token: str
    secret_hash: bytes


def generate() -> NewKey:
    prefix = secrets.token_hex(4)
    secret = secrets.token_urlsafe(32)
    return NewKey(prefix, secret, f"{TOKEN_PREFIX}{prefix}_{secret}", hash_secret(secret))


def parse(token: str) -> tuple[str, str] | None:
    """`ct_<prefix>_<geheim>` → `(prefix, geheim)`; iets anders → `None`."""
    match = _TOKEN_RE.match(token.strip())
    return (match.group(1), match.group(2)) if match else None


def hash_secret(secret: str) -> bytes:
    return hashlib.sha256(secret.encode()).digest()


def secret_matches(secret: str, stored: bytes) -> bool:
    return hmac.compare_digest(hash_secret(secret), stored)


def allowed_scopes(role: UserRole) -> frozenset[ApiKeyScope]:
    """Een key krijgt nooit meer dan de rol van zijn eigenaar."""
    if role == UserRole.ADMIN:
        return frozenset(ApiKeyScope)
    if role == UserRole.EDITOR:
        return READ_SCOPES | WRITE_SCOPES
    return READ_SCOPES


def may_write(scopes: list[str]) -> bool:
    """Een key zonder schrijf-scope mag alleen lezen (zoals een Viewer)."""
    return any(scope in WRITE_SCOPES for scope in scopes)


def push_only(scopes: list[str]) -> bool:
    """Alleen `snapshots:push`: de key mag enkel pagina's aanleveren (POST /agent-snapshots)."""
    return bool(scopes) and all(scope in PUSH_ONLY for scope in scopes)


def may_push(scopes: list[str]) -> bool:
    return ApiKeyScope.SNAPSHOTS_PUSH in scopes or ApiKeyScope.SERVICES_WRITE in scopes
