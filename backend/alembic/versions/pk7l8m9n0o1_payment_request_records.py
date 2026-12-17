"""Add payment request replay records."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "pk7l8m9n0o1"
down_revision = "oj6k7l8m9n0"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "payment_request_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_by_id", postgresql.UUID(as_uuid=True)),
        sa.Column("updated_by_id", postgresql.UUID(as_uuid=True)),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("companies.id")),
        sa.Column("operation", sa.String(40), nullable=False),
        sa.Column("key", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("result_id", postgresql.UUID(as_uuid=True), nullable=False),
    )
    op.create_index("uq_payment_request_scope", "payment_request_records",
                    ["company_id", "operation", "key"], unique=True)


def downgrade():
    op.drop_index("uq_payment_request_scope", table_name="payment_request_records")
    op.drop_table("payment_request_records")
