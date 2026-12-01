"""Record provenance for a reviewed source without a retained snapshot."""

import sqlalchemy as sa
from alembic import op

revision = "0002_source_provenance"
down_revision = "0001_initial"


def upgrade() -> None:
    # The initial migration uses current metadata, so a fresh database may have these already.
    op.add_column("sources", sa.Column("locator", sa.Text()), if_not_exists=True)
    op.add_column("sources", sa.Column("retrieved_at", sa.DateTime(timezone=True)), if_not_exists=True)


def downgrade() -> None:
    op.drop_column("sources", "retrieved_at")
    op.drop_column("sources", "locator")
