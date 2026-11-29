"""Initial schema with append-only triggers.

Revision ID: 0001_initial
"""

from alembic import op

from venture_os.db.schema import APPEND_ONLY, TRIGGER_FUNCTION, metadata

revision = "0001_initial"
down_revision = None


def upgrade() -> None:
    bind = op.get_bind()
    metadata.create_all(bind)
    op.execute(TRIGGER_FUNCTION)
    for table in APPEND_ONLY:
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION vdos_forbid_mutation();"
        )


def downgrade() -> None:
    bind = op.get_bind()
    for table in APPEND_ONLY:
        op.execute(f"DROP TRIGGER IF EXISTS {table}_append_only ON {table};")
    metadata.drop_all(bind)
    op.execute("DROP FUNCTION IF EXISTS vdos_forbid_mutation();")
