"""update default welcome notification brand

Revision ID: ni5g6h7i8j9
Revises: mh4e5f6a7b8c
Create Date: 2026-10-06
"""
from alembic import op

revision = "ni5g6h7i8j9"
down_revision = "mh4e5f6a7b8c"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Update only the untouched built-in default. Preserve customized templates.
    op.execute(
        "UPDATE notification_templates "
        "SET title_template = '¡Bienvenido a Lumefy!' "
        "WHERE code = 'WELCOME' AND title_template = '¡Bienvenido a Jaofy!'"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE notification_templates "
        "SET title_template = '¡Bienvenido a Jaofy!' "
        "WHERE code = 'WELCOME' AND title_template = '¡Bienvenido a Lumefy!'"
    )
