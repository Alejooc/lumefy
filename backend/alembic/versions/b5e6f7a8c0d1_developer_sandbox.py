"""Add isolated developer catalog sandboxes."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "b5e6f7a8c0d1"
down_revision = "a4d5e6f7a8c0"
branch_labels = None
depends_on = None


def upgrade():
    uid = postgresql.UUID(as_uuid=True)
    op.create_table("developer_sandboxes",
        sa.Column("organization_id", uid, sa.ForeignKey("developer_organizations.id"), primary_key=True),
        sa.Column("company_id", uid, sa.ForeignKey("companies.id"), nullable=False, unique=True))


def downgrade():
    op.drop_table("developer_sandboxes")
