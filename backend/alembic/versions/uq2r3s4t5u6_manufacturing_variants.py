"""Track selected variants in manufacturing bills of materials."""
from alembic import op
import sqlalchemy as sa

revision = "uq2r3s4t5u6"
down_revision = "tp1q2r3s4t5"
branch_labels = None
depends_on = None


def upgrade():
    for table in ("bills_of_materials", "bill_of_materials_lines"):
        op.add_column(table, sa.Column("variant_id", sa.Uuid(), nullable=True))
        op.create_foreign_key(f"fk_{table}_variant", table, "product_variants", ["variant_id"], ["id"])


def downgrade():
    for table in ("bill_of_materials_lines", "bills_of_materials"):
        op.drop_constraint(f"fk_{table}_variant", table, type_="foreignkey")
        op.drop_column(table, "variant_id")
