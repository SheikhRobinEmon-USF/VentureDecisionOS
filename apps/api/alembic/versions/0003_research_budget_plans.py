"""Append-only cross-venture research budget plans.

Revision ID: 0003_research_budget_plans
"""

from alembic import op

from venture_os.db.schema import research_budget_plans

revision = "0003_research_budget_plans"
down_revision = "0002_source_provenance"


def upgrade() -> None:
    # The initial migration builds current metadata, so a fresh database may already have this table.
    research_budget_plans.create(op.get_bind(), checkfirst=True)
    op.execute("DROP TRIGGER IF EXISTS research_budget_plans_append_only ON research_budget_plans;")
    op.execute(
        "CREATE TRIGGER research_budget_plans_append_only BEFORE UPDATE OR DELETE ON research_budget_plans "
        "FOR EACH ROW EXECUTE FUNCTION vdos_forbid_mutation();"
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS research_budget_plans_append_only ON research_budget_plans;")
    research_budget_plans.drop(op.get_bind(), checkfirst=True)
