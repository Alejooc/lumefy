"""Make catalog search indexes restorable with a restricted search path."""
from alembic import op

revision = "so0p1q2r3s4"
down_revision = "rn9o0p1q2r3"
branch_labels = None
depends_on = None


def upgrade():
    # pg_restore uses an empty search_path when rebuilding expression indexes.
    op.execute("""
        CREATE OR REPLACE FUNCTION lumefy_unaccent(text)
        RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
        AS $$ SELECT public.unaccent($1) $$
    """)


def downgrade():
    op.execute("""
        CREATE OR REPLACE FUNCTION lumefy_unaccent(text)
        RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
        AS $$ SELECT unaccent($1) $$
    """)
