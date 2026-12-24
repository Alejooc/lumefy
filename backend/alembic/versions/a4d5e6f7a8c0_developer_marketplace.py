"""Developer organizations, applications and version review."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "a4d5e6f7a8c0"
down_revision = "a4d5e6f7a8b9"
branch_labels = None
depends_on = None


def upgrade():
    uid = postgresql.UUID(as_uuid=True)
    op.add_column("app_definitions", sa.Column("publisher_name", sa.String(120), nullable=True))
    op.add_column("app_definitions", sa.Column("privacy_url", sa.String(), nullable=True))
    op.add_column("app_definitions", sa.Column("icon_url", sa.String(), nullable=True))
    op.add_column("app_definitions", sa.Column("screenshots", sa.JSON(), nullable=True))
    op.add_column("app_webhook_deliveries", sa.Column("outbox_event_id", uid, nullable=True))
    op.add_column("app_webhook_deliveries", sa.Column("next_attempt_at", sa.DateTime(), nullable=True))
    op.create_foreign_key("fk_app_webhook_outbox", "app_webhook_deliveries", "outbox_events",
                          ["outbox_event_id"], ["id"])
    op.create_unique_constraint("uq_app_webhook_event_install", "app_webhook_deliveries", ["outbox_event_id", "install_id"])
    op.create_index("ix_app_webhook_deliveries_next_attempt_at", "app_webhook_deliveries", ["next_attempt_at"])
    op.create_table(
        "developer_organizations",
        sa.Column("id", uid, primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "developer_memberships",
        sa.Column("organization_id", uid, sa.ForeignKey("developer_organizations.id"), primary_key=True),
        sa.Column("user_id", uid, sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("role", sa.String(20), nullable=False),
    )
    op.create_table(
        "developer_assets",
        sa.Column("id", uid, primary_key=True),
        sa.Column("organization_id", uid, sa.ForeignKey("developer_organizations.id"), nullable=False),
        sa.Column("extension", sa.String(8), nullable=False),
        sa.Column("content_type", sa.String(40), nullable=False),
        sa.Column("is_public", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_developer_assets_organization_id", "developer_assets", ["organization_id"])
    op.create_table(
        "developer_applications",
        sa.Column("id", uid, primary_key=True),
        sa.Column("organization_id", uid, sa.ForeignKey("developer_organizations.id"), nullable=False),
        sa.Column("slug", sa.String(80), nullable=False, unique=True),
        sa.Column("definition_id", uid, sa.ForeignKey("app_definitions.id"), nullable=True, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_developer_applications_organization_id", "developer_applications", ["organization_id"])
    op.create_table(
        "developer_app_versions",
        sa.Column("id", uid, primary_key=True),
        sa.Column("application_id", uid, sa.ForeignKey("developer_applications.id"), nullable=False),
        sa.Column("version", sa.String(40), nullable=False),
        sa.Column("manifest", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(30), nullable=False),
        sa.Column("history", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("application_id", "version", name="uq_developer_app_version"),
    )
    op.create_index("ix_developer_app_versions_application_id", "developer_app_versions", ["application_id"])
    op.create_table(
        "developer_app_invitations",
        sa.Column("id", uid, primary_key=True),
        sa.Column("definition_id", uid, sa.ForeignKey("app_definitions.id"), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("company_id", uid, sa.ForeignKey("companies.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_developer_app_invitations_definition_id", "developer_app_invitations", ["definition_id"])
    op.create_index("ix_developer_app_invitations_company_id", "developer_app_invitations", ["company_id"])


def downgrade():
    op.drop_table("developer_app_invitations")
    op.drop_index("ix_app_webhook_deliveries_next_attempt_at", table_name="app_webhook_deliveries")
    op.drop_constraint("uq_app_webhook_event_install", "app_webhook_deliveries", type_="unique")
    op.drop_constraint("fk_app_webhook_outbox", "app_webhook_deliveries", type_="foreignkey")
    op.drop_column("app_webhook_deliveries", "next_attempt_at")
    op.drop_column("app_webhook_deliveries", "outbox_event_id")
    op.drop_table("developer_app_versions")
    op.drop_table("developer_applications")
    op.drop_table("developer_assets")
    op.drop_table("developer_memberships")
    op.drop_table("developer_organizations")
    op.drop_column("app_definitions", "screenshots")
    op.drop_column("app_definitions", "privacy_url")
    op.drop_column("app_definitions", "icon_url")
    op.drop_column("app_definitions", "publisher_name")
