"""API-keys voor scripts en monitoring: maken, oplijsten, intrekken en controleren.

Een key handelt als zijn eigenaar, met hoogstens de scopes die bij diens rol passen
(domain/auth/api_keys.py). Zonder schrijf-scope mag hij alleen lezen.
"""

import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from cssthema.db.models import ApiKey, User
from cssthema.db.models.enums import ApiKeyScope, UserRole
from cssthema.domain.auth import api_keys as keys
from cssthema.services import audit
from cssthema.services.context import ServiceContext, utcnow
from cssthema.services.errors import InvalidInputError, NotFoundError, field_error

MAX_ACTIVE_PER_USER = 50


async def list_keys(ctx: ServiceContext, *, all_users: bool) -> list[ApiKey]:
    query = select(ApiKey).order_by(ApiKey.created_at.desc())
    if not all_users:
        query = query.where(ApiKey.user_id == ctx.actor.user_id)
    return list((await ctx.session.scalars(query)).all())


async def create_key(
    ctx: ServiceContext,
    user: User,
    *,
    name: str,
    scopes: list[ApiKeyScope],
    expires_at: datetime | None,
) -> tuple[ApiKey, str]:
    """Nieuwe key; geeft de rij en het volledige token (alleen nu zichtbaar)."""
    allowed = keys.allowed_scopes(user.role)
    too_much = sorted(scope.value for scope in scopes if scope not in allowed)
    if too_much:
        raise InvalidInputError(
            "Scope hoger dan je rol",
            errors=[
                field_error(
                    "scopes", f"Je rol ({user.role.value}) mag niet: {', '.join(too_much)}."
                )
            ],
        )
    if not scopes:
        raise InvalidInputError(
            "Geen scopes", errors=[field_error("scopes", "Kies minstens één scope.")]
        )
    if expires_at is not None and expires_at <= utcnow():
        raise InvalidInputError(
            "Vervaldatum ligt in het verleden",
            errors=[field_error("expires_at", "Kies een datum in de toekomst.")],
        )
    active = await ctx.session.scalars(
        select(ApiKey.id).where(ApiKey.user_id == user.id, ApiKey.revoked_at.is_(None))
    )
    if len(active.all()) >= MAX_ACTIVE_PER_USER:
        raise InvalidInputError(
            "Te veel keys",
            errors=[field_error("name", f"Hoogstens {MAX_ACTIVE_PER_USER} actieve keys.")],
        )
    new = keys.generate()
    row = ApiKey(
        id=uuid.uuid4(),
        user_id=user.id,
        name=name.strip(),
        prefix=new.prefix,
        secret_hash=new.secret_hash,
        scopes=sorted({scope.value for scope in scopes}),
        expires_at=expires_at,
    )
    ctx.session.add(row)
    await ctx.session.flush()
    audit.record(
        ctx,
        "api_key.create",
        entity_type="api_key",
        entity_id=row.id,
        changes={"name": row.name, "prefix": row.prefix, "scopes": row.scopes},
    )
    await ctx.session.commit()
    await ctx.session.refresh(row)
    return row, new.token


async def rename_key(
    ctx: ServiceContext, key_id: uuid.UUID, name: str, *, any_user: bool
) -> ApiKey:
    """Andere naam voor een key (R10-6); geheim, scopes en vervaldatum blijven."""
    row = await ctx.session.get(ApiKey, key_id)
    if row is None or (not any_user and row.user_id != ctx.actor.user_id):
        raise NotFoundError("API-key niet gevonden")
    new = name.strip()
    if not new:
        raise InvalidInputError("Lege naam", errors=[field_error("name", "Geef een naam.")])
    if new != row.name:
        audit.record(
            ctx,
            "api_key.rename",
            entity_type="api_key",
            entity_id=row.id,
            changes={"name": [row.name, new], "prefix": row.prefix},
        )
        row.name = new
        await ctx.session.commit()
        await ctx.session.refresh(row)
    return row


async def revoke_key(ctx: ServiceContext, key_id: uuid.UUID, *, any_user: bool) -> None:
    row = await ctx.session.get(ApiKey, key_id)
    if row is None or (not any_user and row.user_id != ctx.actor.user_id):
        raise NotFoundError("API-key niet gevonden")
    if row.revoked_at is None:
        row.revoked_at = utcnow()
        audit.record(
            ctx,
            "api_key.revoke",
            entity_type="api_key",
            entity_id=row.id,
            changes={"prefix": row.prefix},
        )
        await ctx.session.commit()


async def authenticate(session: AsyncSession, token: str) -> tuple[ApiKey, User] | None:
    """Geldige, niet ingetrokken en niet verlopen key van een actieve gebruiker, of `None`."""
    parsed = keys.parse(token)
    if parsed is None:
        return None
    prefix, secret = parsed
    row = await session.scalar(select(ApiKey).where(ApiKey.prefix == prefix))
    if row is None or not keys.secret_matches(secret, row.secret_hash):
        return None
    now = utcnow()
    if row.revoked_at is not None or (row.expires_at is not None and row.expires_at <= now):
        return None
    user = await session.get(User, row.user_id)
    if user is None or not user.is_active:
        return None
    # Hoogstens één schrijf per minuut per key, zodat monitoring de database niet bezighoudt.
    if row.last_used_at is None or (now - row.last_used_at).total_seconds() > 60:
        row.last_used_at = now
        await session.commit()
    return row, user


def effective_role(user: User, scopes: list[str]) -> UserRole:
    """Een key zonder schrijf-scope gedraagt zich als Viewer."""
    return user.role if keys.may_write(scopes) else UserRole.VIEWER
