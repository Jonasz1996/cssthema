"""Audit-log retentie: oude rijen weg (ondanks de append-only-trigger), recente blijven."""

import uuid
from datetime import timedelta

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from cssthema.db.models import AuditLog
from cssthema.services import audit
from cssthema.services.context import utcnow


async def test_prune_removes_only_old_rows_and_logs_itself(engine: AsyncEngine) -> None:
    maker = async_sessionmaker(engine, expire_on_commit=False)
    nieuw = f"it.nieuw-{uuid.uuid4().hex[:8]}"
    async with maker() as session:
        old = AuditLog(action="it.oud", entity_type="it", at=utcnow() - timedelta(days=800))
        new = AuditLog(action=nieuw, entity_type="it")
        session.add_all([old, new])
        await session.commit()

        assert await audit.prune(session, 0) == 0
        removed = await audit.prune(session, 730)
        assert removed >= 1
        actions = set(
            (
                await session.scalars(
                    select(AuditLog.action).where(AuditLog.entity_type.in_(["it", "audit"]))
                )
            ).all()
        )
        assert "it.oud" not in actions
        assert {nieuw, "audit.prune"} <= actions

        # Buiten prune blijft de tabel append-only.
        with pytest.raises(DBAPIError, match="not allowed"):
            await session.execute(text("DELETE FROM audit_logs WHERE action = :a"), {"a": nieuw})
        await session.rollback()
        count = await session.scalar(select(func.count()).where(AuditLog.action == nieuw))
        assert count == 1
