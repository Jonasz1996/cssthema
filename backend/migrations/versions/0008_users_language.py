"""users.language en de standaardtaal: dashboard in het Engels of Nederlands (13/12)

Een bestaande installatie (er zijn al accounts naast de dev-gebruiker van 0002) blijft standaard
Nederlands; een nieuwe begint in het Engels (publieke release). Een admin wijzigt dat in
Beheer > Systeem, of met DEFAULT_LANGUAGE.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-13 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("language", sa.String(length=16), nullable=True))
    op.execute(
        """
        INSERT INTO settings (key, value, updated_at)
        SELECT 'taal', '{"standaard": "nl"}'::jsonb, now()
        WHERE EXISTS (
            SELECT 1 FROM users WHERE id <> '00000000-0000-7000-8000-000000000001'
        )
          AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'taal')
        """
    )


def downgrade() -> None:
    op.execute("DELETE FROM settings WHERE key = 'taal'")
    op.drop_column("users", "language")
