"""context_note: allow MED-RT disease contexts ("disease:<class id>")

Revision ID: c4e1d2a7b9f3
Revises: bc397d056053
Create Date: 2026-11-20

Written by hand: autogenerate does not see CHECK-constraint changes.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c4e1d2a7b9f3"
down_revision: str | None = "bc397d056053"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD = "context IN ('pregnancy', 'renal', 'hepatic', 'paediatric', 'geriatric')"
NEW = (
    "context IN ('pregnancy', 'renal', 'hepatic', 'paediatric', 'geriatric') "
    "OR context LIKE 'disease:%'"
)


def upgrade() -> None:
    op.drop_constraint(op.f("ck_context_note_context_valid"), "context_note", type_="check")
    op.alter_column("context_note", "context", type_=sa.String(40), existing_type=sa.String(16))
    op.create_check_constraint(op.f("ck_context_note_context_valid"), "context_note", NEW)


def downgrade() -> None:
    op.execute("DELETE FROM context_note WHERE context LIKE 'disease:%'")
    op.drop_constraint(op.f("ck_context_note_context_valid"), "context_note", type_="check")
    op.alter_column("context_note", "context", type_=sa.String(16), existing_type=sa.String(40))
    op.create_check_constraint(op.f("ck_context_note_context_valid"), "context_note", OLD)
