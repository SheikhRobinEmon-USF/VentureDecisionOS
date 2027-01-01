"""Append-only customer concentration analyses.

Revision ID: 0004_concentration_analyses
"""

from alembic import op

from venture_os.db.schema import concentration_analyses

revision = "0004_concentration_analyses"
down_revision = "0003_research_budget_plans"


def upgrade() -> None:
    # The initial migration builds current metadata, so a fresh database may already have this table.
    concentration_analyses.create(op.get_bind(), checkfirst=True)
    op.execute("DROP TRIGGER IF EXISTS concentration_analyses_append_only ON concentration_analyses;")
    op.execute(
        "CREATE TRIGGER concentration_analyses_append_only BEFORE UPDATE OR DELETE ON concentration_analyses "
        "FOR EACH ROW EXECUTE FUNCTION vdos_forbid_mutation();"
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS concentration_analyses_append_only ON concentration_analyses;")
    concentration_analyses.drop(op.get_bind(), checkfirst=True)
