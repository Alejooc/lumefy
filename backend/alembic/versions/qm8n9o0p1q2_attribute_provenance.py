"""Track imported values before removing deselected attributes."""
from alembic import op
import sqlalchemy as sa

revision = "qm8n9o0p1q2"
down_revision = "pk7l8m9n0o1"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("integration_record_links", sa.Column(
        "imported_attributes", sa.JSON(), nullable=False, server_default=sa.text("'{}'::json")))
    op.alter_column("integration_record_links", "imported_attributes", server_default=None)


def downgrade():
    op.drop_column("integration_record_links", "imported_attributes")
