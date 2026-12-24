"""Add company-scoped product and variant supplier offers.

Revision ID: x1a2b3c4d5e6f
Revises: wx4y5z6a7b8c
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "x1a2b3c4d5e6f"
down_revision = "wx4y5z6a7b8c"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "supplier_product_links",
        sa.Column("supplier_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("product_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("variant_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("supplier_sku", sa.String(length=255), nullable=True),
        sa.Column("external_id", sa.String(length=255), nullable=True),
        sa.Column("unit_cost", sa.Numeric(16, 4), nullable=True),
        sa.Column("currency", sa.String(length=3), nullable=True),
        sa.Column("minimum_order_quantity", sa.Numeric(16, 4), nullable=True),
        sa.Column("lead_time_days", sa.Integer(), nullable=True),
        sa.Column("is_preferred", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("source", sa.String(length=24), server_default="manual", nullable=False),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_by_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("updated_by_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.ForeignKeyConstraint(["supplier_id"], ["suppliers.id"]),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["variant_id"], ["product_variants.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_supplier_product_links_supplier_id", "supplier_product_links", ["supplier_id"])
    op.create_index("ix_supplier_product_links_product_id", "supplier_product_links", ["product_id"])
    op.create_index("ix_supplier_product_links_variant_id", "supplier_product_links", ["variant_id"])
    op.create_index(
        "uq_supplier_product_link_general", "supplier_product_links",
        ["company_id", "supplier_id", "product_id"], unique=True,
        postgresql_where=sa.text("variant_id IS NULL"),
    )
    op.create_index(
        "uq_supplier_product_link_variant", "supplier_product_links",
        ["company_id", "supplier_id", "variant_id"], unique=True,
        postgresql_where=sa.text("variant_id IS NOT NULL"),
    )
    op.create_index(
        "uq_supplier_product_link_preferred_general", "supplier_product_links",
        ["company_id", "product_id"], unique=True,
        postgresql_where=sa.text("variant_id IS NULL AND is_preferred = true AND is_active = true"),
    )
    op.create_index(
        "uq_supplier_product_link_preferred_variant", "supplier_product_links",
        ["company_id", "variant_id"], unique=True,
        postgresql_where=sa.text("variant_id IS NOT NULL AND is_preferred = true AND is_active = true"),
    )

    # Keep mismatched legacy associations visible for review without guessing
    # which tenant owns either record. The original supplier_id is untouched.
    op.create_table(
        "supplier_product_migration_issues",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("product_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("supplier_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("reason", sa.String(length=80), nullable=False),
        sa.Column("recorded_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
    )
    op.execute(sa.text("""
        INSERT INTO supplier_product_links (
            id, company_id, supplier_id, product_id, variant_id,
            is_preferred, source, is_active, created_at, updated_at
        )
        SELECT p.id, p.company_id, p.supplier_id, p.id, NULL,
               true, 'legacy', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
          FROM products p
          JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.supplier_id IS NOT NULL
           AND p.company_id IS NOT NULL
           AND s.company_id = p.company_id
    """))
    op.execute(sa.text("""
        INSERT INTO supplier_product_migration_issues (id, product_id, supplier_id, reason)
        SELECT gen_random_uuid(), p.id, p.supplier_id,
               CASE WHEN s.id IS NULL THEN 'supplier_missing' ELSE 'company_mismatch' END
          FROM products p
          LEFT JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.supplier_id IS NOT NULL
           AND (s.id IS NULL OR p.company_id IS NULL OR s.company_id IS DISTINCT FROM p.company_id)
    """))


def downgrade():
    # Block rollback once offers with no legacy projection exist. This avoids
    # silently deleting additional supplier/variant relationships.
    connection = op.get_bind()
    unsupported = connection.execute(sa.text("""
        SELECT count(*) FROM supplier_product_links
         WHERE source <> 'legacy' OR variant_id IS NOT NULL OR is_preferred = false
    """)).scalar_one()
    if unsupported:
        raise RuntimeError(
            "No se puede revertir: existen ofertas nuevas de proveedor sin proyección segura al esquema anterior."
        )
    op.drop_table("supplier_product_migration_issues")
    op.drop_index("uq_supplier_product_link_preferred_variant", table_name="supplier_product_links")
    op.drop_index("uq_supplier_product_link_preferred_general", table_name="supplier_product_links")
    op.drop_index("uq_supplier_product_link_variant", table_name="supplier_product_links")
    op.drop_index("uq_supplier_product_link_general", table_name="supplier_product_links")
    op.drop_index("ix_supplier_product_links_variant_id", table_name="supplier_product_links")
    op.drop_index("ix_supplier_product_links_product_id", table_name="supplier_product_links")
    op.drop_index("ix_supplier_product_links_supplier_id", table_name="supplier_product_links")
    op.drop_table("supplier_product_links")
