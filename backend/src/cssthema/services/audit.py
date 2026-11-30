"""Audit-log: elke muterende actie schrijft een rij in dezelfde transactie (docs/02 § 3.7).

`changes` blijft compact (`{"version": 8}`, `{"slug": [oud, nieuw]}`): nooit volledige
CSS of geheimen (docs/03 § 4.13). Autosaves van de draft worden niet gelogd.
"""

import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, text
from sqlalchemy.ext.asyncio import AsyncSession

from cssthema.db.models import AuditLog
from cssthema.services.context import ServiceContext, utcnow


def record(
    ctx: ServiceContext,
    action: str,
    *,
    entity_id: uuid.UUID | None,
    changes: dict[str, Any] | None = None,
    entity_type: str = "theme",
) -> None:
    actor = ctx.actor
    ctx.session.add(
        AuditLog(
            actor_user_id=actor.user_id,
            actor_api_key_id=actor.api_key_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            ip=actor.ip,
            user_agent=actor.user_agent,
            request_id=actor.request_id,
            changes=changes or {},
        )
    )


async def prune(session: AsyncSession, retention_days: int) -> int:
    """Verwijdert audit-rijen ouder dan `retention_days` (0 = niets). Geeft het aantal terug."""
    if retention_days <= 0:
        return 0
    cutoff = utcnow() - timedelta(days=retention_days)
    # audit_logs is append-only (trigger, migratie 0001); alleen deze transactie mag wissen.
    await session.execute(text("SELECT set_config('cssthema.allow_mutation', 'on', true)"))
    result = await session.execute(delete(AuditLog).where(AuditLog.at < cutoff))
    removed = int(result.rowcount or 0)  # type: ignore[attr-defined]
    if removed:
        # Het wissen zelf blijft zichtbaar in het logboek.
        session.add(
            AuditLog(
                action="audit.prune",
                entity_type="audit",
                changes={"removed": removed, "older_than_days": retention_days},
            )
        )
    await session.commit()
    return removed
