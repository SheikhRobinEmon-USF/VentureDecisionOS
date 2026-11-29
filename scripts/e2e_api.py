"""Start the API for browser E2E against an isolated, freshly seeded test database."""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault(
    "DATABASE_URL",
    os.environ.get("E2E_DATABASE_URL", "postgresql+psycopg://venture:venture@127.0.0.1:5432/venture_os_e2e"),
)
sys.path.insert(0, str(ROOT / "apps/api/src"))

import uvicorn
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text

url = os.environ["DATABASE_URL"]
eng = create_engine(url)
with eng.begin() as c:
    c.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
cfg = Config(str(ROOT / "apps/api/alembic.ini"))
cfg.set_main_option("script_location", str(ROOT / "apps/api/alembic"))
cfg.set_main_option("sqlalchemy.url", url)
command.upgrade(cfg, "head")

from venture_os.db import store
from venture_os.seed import load_seed

with eng.begin() as c:
    store.seed_from_fixture(c, load_seed())
uvicorn.run("venture_os.main:app", host="127.0.0.1", port=8000, log_level="warning")
