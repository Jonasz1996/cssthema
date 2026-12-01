"""users.sso_subject: een lokaal account expliciet aan Authentik koppelen (SSO-principe, S4)

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-01 07:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("sso_subject", sa.String(length=255), nullable=True))
    op.create_unique_constraint(op.f("uq_users_sso_subject"), "users", ["sso_subject"])


def downgrade() -> None:
    op.drop_constraint(op.f("uq_users_sso_subject"), "users", type_="unique")
    op.drop_column("users", "sso_subject")
