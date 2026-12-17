"""add warehouse transfer lifecycle

Revision ID: mh4e5f6a7b8c
Revises: lg3c4d5e6f7
Create Date: 2026-10-06
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "mh4e5f6a7b8c"
down_revision = "lg3c4d5e6f7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Create the enum explicitly once, then prevent create_table() from
    # emitting a second CREATE TYPE for the same PostgreSQL enum.
    status = postgresql.ENUM(
        "DRAFT", "IN_TRANSIT", "PARTIALLY_RECEIVED", "RECEIVED", "CANCELLED",
        name="inventorytransferstatus", create_type=False,
    )
    status.create(op.get_bind(), checkfirst=True)
    op.create_table(
        "inventory_transfers",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("companies.id"), nullable=False),
        sa.Column("created_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id")),
        sa.Column("updated_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id")),
        sa.Column("code", sa.String(40), nullable=False, unique=True),
        sa.Column("source_branch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("branches.id"), nullable=False),
        sa.Column("source_warehouse_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("warehouses.id"), nullable=False),
        sa.Column("destination_branch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("branches.id"), nullable=False),
        sa.Column("destination_warehouse_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("warehouses.id"), nullable=False),
        sa.Column("status", status, nullable=False, server_default="DRAFT"),
        sa.Column("notes", sa.String()),
        sa.Column("dispatched_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id")),
        sa.Column("received_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id")),
        sa.Column("dispatched_at", sa.DateTime()),
        sa.Column("received_at", sa.DateTime()),
        sa.Column("cancelled_at", sa.DateTime()),
    )
    op.create_index("ix_inventory_transfers_company_status", "inventory_transfers", ["company_id", "status"])
    op.create_table(
        "inventory_transfer_lines",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("companies.id"), nullable=False),
        sa.Column("created_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id")),
        sa.Column("updated_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id")),
        sa.Column("transfer_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("inventory_transfers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("product_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("products.id"), nullable=False),
        sa.Column("variant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("product_variants.id", ondelete="SET NULL")),
        sa.Column("quantity", sa.Float(), nullable=False),
        sa.Column("received_quantity", sa.Float(), nullable=False, server_default="0"),
        sa.Column("unit_cost", sa.Float(), nullable=False, server_default="0"),
    )
    op.create_index("ix_inventory_transfer_lines_transfer_id", "inventory_transfer_lines", ["transfer_id"])


def downgrade() -> None:
    op.drop_index("ix_inventory_transfer_lines_transfer_id", table_name="inventory_transfer_lines")
    op.drop_table("inventory_transfer_lines")
    op.drop_index("ix_inventory_transfers_company_status", table_name="inventory_transfers")
    op.drop_table("inventory_transfers")
    postgresql.ENUM(name="inventorytransferstatus", create_type=False).drop(op.get_bind(), checkfirst=True)
