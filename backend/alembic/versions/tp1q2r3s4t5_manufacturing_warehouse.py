"""Scope manufacturing orders to a warehouse when selected."""
from alembic import op
import sqlalchemy as sa

revision = "tp1q2r3s4t5"
down_revision = "so0p1q2r3s4"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("manufacturing_orders", sa.Column("warehouse_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("fk_manufacturing_orders_warehouse", "manufacturing_orders", "warehouses", ["warehouse_id"], ["id"])
    op.create_index("ix_manufacturing_orders_warehouse_id", "manufacturing_orders", ["warehouse_id"])


def downgrade():
    op.drop_index("ix_manufacturing_orders_warehouse_id", table_name="manufacturing_orders")
    op.drop_constraint("fk_manufacturing_orders_warehouse", "manufacturing_orders", type_="foreignkey")
    op.drop_column("manufacturing_orders", "warehouse_id")
