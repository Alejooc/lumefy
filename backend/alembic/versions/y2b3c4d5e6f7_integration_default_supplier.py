"""Allow an integration source to declare an explicit company supplier."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "y2b3c4d5e6f7"
down_revision = "x1a2b3c4d5e6f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "integration_sources",
        sa.Column("default_supplier_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_integration_sources_default_supplier_id_suppliers",
        "integration_sources",
        "suppliers",
        ["default_supplier_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_integration_sources_default_supplier_id",
        "integration_sources",
        ["default_supplier_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_integration_sources_default_supplier_id", table_name="integration_sources")
    op.drop_constraint("fk_integration_sources_default_supplier_id_suppliers", "integration_sources", type_="foreignkey")
    op.drop_column("integration_sources", "default_supplier_id")
