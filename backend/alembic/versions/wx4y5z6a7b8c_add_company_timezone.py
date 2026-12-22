"""add company time zone for localized business timestamps

Revision ID: wx4y5z6a7b8c
Revises: vr3w4x5y6z7
Create Date: 2026-12-17
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "wx4y5z6a7b8c"
down_revision: Union[str, None] = "vr3w4x5y6z7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "companies",
        sa.Column("timezone", sa.String(), server_default="America/Bogota", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("companies", "timezone")
