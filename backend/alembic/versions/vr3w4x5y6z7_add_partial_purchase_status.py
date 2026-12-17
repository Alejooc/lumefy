"""add_partial_purchase_status

Revision ID: vr3w4x5y6z7
Revises: uq2r3s4t5u6
Create Date: 2026-12-16

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "vr3w4x5y6z7"
down_revision: Union[str, None] = "uq2r3s4t5u6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # PostgreSQL requires the enum value to be committed before it is used.
    connection = op.get_bind()
    connection.execute(sa.text("COMMIT"))
    connection.execute(sa.text("ALTER TYPE purchasestatus ADD VALUE IF NOT EXISTS 'PARTIAL'"))
    connection.execute(sa.text("BEGIN"))


def downgrade() -> None:
    # Removing an enum label would invalidate persisted partially received orders.
    pass
