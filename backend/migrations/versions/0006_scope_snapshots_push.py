"""api_keys: scope snapshots:push (alleen pagina's aanleveren, voor ClusterForge)

Revision ID: 0006
Revises: 0005
Create Date: 2026-11-30 17:10:00.000000
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD = (
    "'themes:read', 'themes:write', 'themes:publish', 'services:read', "
    "'services:write', 'discovery:run', 'ai:generate', 'audit:read'"
)
_NEW = _OLD + ", 'snapshots:push'"


def _check(scopes: str) -> None:
    op.drop_constraint(op.f("ck_api_keys_scopes_allowed"), "api_keys", type_="check")
    op.create_check_constraint(
        op.f("ck_api_keys_scopes_allowed"), "api_keys", f"scopes <@ ARRAY[{scopes}]::varchar[]"
    )


def upgrade() -> None:
    _check(_NEW)


def downgrade() -> None:
    op.execute(
        "UPDATE api_keys SET scopes = array_remove(scopes, 'snapshots:push'), "
        "revoked_at = coalesce(revoked_at, now()) WHERE 'snapshots:push' = ANY(scopes)"
    )
    _check(_OLD)
