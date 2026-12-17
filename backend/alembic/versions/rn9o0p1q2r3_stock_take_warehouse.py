"""Associate new stock takes with a warehouse."""
from alembic import op
import sqlalchemy as sa

revision = "rn9o0p1q2r3"
down_revision = "qm8n9o0p1q2"
branch_labels = None
depends_on = None


def upgrade():
    # Historical counts had no warehouse scope. Leave them unchanged.
    op.add_column("stock_takes", sa.Column("warehouse_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("fk_stock_takes_warehouse", "stock_takes", "warehouses",
                          ["warehouse_id"], ["id"])
    op.create_index("ix_stock_takes_warehouse_id", "stock_takes", ["warehouse_id"])


def downgrade():
    op.drop_index("ix_stock_takes_warehouse_id", table_name="stock_takes")
    op.drop_constraint("fk_stock_takes_warehouse", "stock_takes", type_="foreignkey")
    op.drop_column("stock_takes", "warehouse_id")
