"""API-keys voor scripts en automatisering (met AUTH_MODE lokaal of oidc).

Formaat `ct_<prefix>_<geheim>`; alleen sha256(geheim) staat in de database, het geheim zelf
zie je één keer bij het aanmaken. Een key handelt als zijn eigenaar, met hoogstens diens rol;
een alleen-lezen-key mag nooit iets wijzigen. Gebruik: `Authorization: Bearer ct_...`.
"""

import hashlib
import hmac
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from cssthema.db.models import ApiKey, AuditLog, User
from cssthema.db.models.enums import ApiKeyScope

TOKEN_PREFIX = "ct_"  # noqa: S105 (voorvoegsel, geen geheim)
READ_SCOPES = [ApiKeyScope.THEMES_READ.value, ApiKeyScope.SERVICES_READ.value]
ALL_SCOPES = [scope.value for scope in ApiKeyScope]
# last_used_at hoogstens om de 5 minuten bijwerken: niet bij elke request schrijven.
_TOUCH_EVERY = timedelta(minutes=5)


def _hash(secret: str) -> bytes:
    return hashlib.sha256(secret.encode()).digest()


def is_read_only(key: ApiKey) -> bool:
    return not set(key.scopes) - set(READ_SCOPES)


def new_token() -> tuple[str, str, str]:
    """(token, prefix, geheim)."""
    prefix = secrets.token_hex(4)
    secret = secrets.token_urlsafe(32)
    return f"{TOKEN_PREFIX}{prefix}_{secret}", prefix, secret


async def create(
    session: AsyncSession,
    owner: User,
    *,
    name: str,
    read_only: bool,
    expires_days: int | None,
    ip: str | None,
) -> tuple[ApiKey, str]:
    token, prefix, secret = new_token()
    key = ApiKey(
        user_id=owner.id,
        name=name.strip()[:80] or "key",
        prefix=prefix,
        secret_hash=_hash(secret),
        scopes=READ_SCOPES if read_only else ALL_SCOPES,
        expires_at=datetime.now(UTC) + timedelta(days=expires_days) if expires_days else None,
    )
    session.add(key)
    await session.flush()
    session.add(
        AuditLog(
            actor_user_id=owner.id,
            action="api_key.create",
            entity_type="user",
            entity_id=owner.id,
            ip=ip,
            changes={"key": prefix, "name": key.name, "alleen_lezen": read_only},
        )
    )
    await session.commit()
    return key, token


async def list_keys(session: AsyncSession) -> list[tuple[ApiKey, str]]:
    result = await session.execute(
        select(ApiKey, User.display_name)
        .join(User, User.id == ApiKey.user_id)
        .order_by(ApiKey.revoked_at.is_not(None), ApiKey.created_at.desc())
    )
    return [(key, name) for key, name in result.all()]


async def revoke(
    session: AsyncSession, key_id: uuid.UUID, actor: User, ip: str | None
) -> ApiKey | None:
    key = await session.get(ApiKey, key_id)
    if key is None:
        return None
    if key.revoked_at is None:
        key.revoked_at = datetime.now(UTC)
        session.add(
            AuditLog(
                actor_user_id=actor.id,
                action="api_key.revoke",
                entity_type="user",
                entity_id=key.user_id,
                ip=ip,
                changes={"key": key.prefix, "name": key.name},
            )
        )
        await session.commit()
    return key


async def authenticate(session: AsyncSession, token: str) -> tuple[ApiKey, User] | None:
    """Geldige, niet ingetrokken en niet verlopen key van een actieve gebruiker, anders None."""
    if not token.startswith(TOKEN_PREFIX) or len(token) > 200:
        return None
    prefix, _, secret = token[len(TOKEN_PREFIX) :].partition("_")
    if not prefix or not secret:
        return None
    key = (
        await session.execute(select(ApiKey).where(ApiKey.prefix == prefix))
    ).scalar_one_or_none()
    if key is None or not hmac.compare_digest(key.secret_hash, _hash(secret)):
        return None
    now = datetime.now(UTC)
    if key.revoked_at is not None or (key.expires_at is not None and key.expires_at < now):
        return None
    user = await session.get(User, key.user_id)
    if user is None or not user.is_active:
        return None
    if key.last_used_at is None or now - key.last_used_at > _TOUCH_EVERY:
        key.last_used_at = now
        await session.commit()
    return key, user
