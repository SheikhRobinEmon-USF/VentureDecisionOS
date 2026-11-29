"""Load the pinned seed ventures into PostgreSQL (idempotent).

Run: uv run --project apps/api python scripts/seed_data.py [--reset]
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps/api/src"))

from venture_os.db import store  # noqa: E402
from venture_os.db.session import get_engine  # noqa: E402
from venture_os.seed import load_seed  # noqa: E402

with get_engine().begin() as conn:
    if "--reset" in sys.argv:
        store.reset_workspace(conn)
    created = store.seed_from_fixture(conn, load_seed())
print("seeded:", created or "nothing new (already present)")
