"""add idempotency to manual SaaS billing records

Revision ID: lg3c4d5e6f7
Revises: kf2b3c4d5e6f
Create Date: 2026-10-06
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "lg3c4d5e6f7"
down_revision = "kf2b3c4d5e6f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("saas_billing_records", sa.Column("idempotency_key", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("saas_billing_records", sa.Column("payload_hash", sa.String(64), nullable=True))
    op.execute("UPDATE saas_billing_records SET idempotency_key = gen_random_uuid() WHERE idempotency_key IS NULL")
    op.execute("UPDATE saas_billing_records SET payload_hash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' WHERE payload_hash IS NULL")
    op.alter_column("saas_billing_records", "idempotency_key", nullable=False)
    op.alter_column("saas_billing_records", "payload_hash", nullable=False)
    op.create_unique_constraint(
        "uq_saas_billing_company_idempotency",
        "saas_billing_records",
        ["company_id", "idempotency_key"],
    )


def downgrade() -> None:
    op.drop_constraint("uq_saas_billing_company_idempotency", "saas_billing_records", type_="unique")
    op.drop_column("saas_billing_records", "payload_hash")
    op.drop_column("saas_billing_records", "idempotency_key")
