"""Track quantities returned to suppliers per purchase line."""

from alembic import op
import sqlalchemy as sa


revision = "a4d5e6f7a8b9"
down_revision = "z3c4d5e6f7a8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "purchase_order_items",
        sa.Column("returned_qty", sa.Float(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("purchase_order_items", "returned_qty")
