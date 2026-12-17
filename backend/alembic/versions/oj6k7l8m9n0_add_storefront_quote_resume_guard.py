"""protect payment intents resumed from shipping quotes

Revision ID: oj6k7l8m9n0
Revises: ni5g6h7i8j9
Create Date: 2026-10-07
"""

from alembic import op
import sqlalchemy as sa


revision = "oj6k7l8m9n0"
down_revision = "ni5g6h7i8j9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "storefront_orders",
        sa.Column("quote_resume_required", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.alter_column("storefront_orders", "quote_resume_required", server_default=None)


def downgrade() -> None:
    op.drop_column("storefront_orders", "quote_resume_required")
