"""Add source-scoped supplier and brand homologation targets."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "z3c4d5e6f7a8"
down_revision = "y2b3c4d5e6f7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("integration_record_links", sa.Column("local_supplier_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("integration_record_links", sa.Column("local_brand_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key(
        "fk_integration_record_links_local_supplier_id_suppliers",
        "integration_record_links", "suppliers", ["local_supplier_id"], ["id"], ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_integration_record_links_local_brand_id_brands",
        "integration_record_links", "brands", ["local_brand_id"], ["id"], ondelete="SET NULL",
    )
    op.create_index("ix_integration_record_links_local_supplier_id", "integration_record_links", ["local_supplier_id"])
    op.create_index("ix_integration_record_links_local_brand_id", "integration_record_links", ["local_brand_id"])


def downgrade() -> None:
    op.drop_index("ix_integration_record_links_local_brand_id", table_name="integration_record_links")
    op.drop_index("ix_integration_record_links_local_supplier_id", table_name="integration_record_links")
    op.drop_constraint("fk_integration_record_links_local_brand_id_brands", "integration_record_links", type_="foreignkey")
    op.drop_constraint("fk_integration_record_links_local_supplier_id_suppliers", "integration_record_links", type_="foreignkey")
    op.drop_column("integration_record_links", "local_brand_id")
    op.drop_column("integration_record_links", "local_supplier_id")
