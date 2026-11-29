import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "apps/api/src"))
TEST_DB = os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://venture:venture@127.0.0.1:5432/venture_os_test")
os.environ["DATABASE_URL"] = TEST_DB
os.environ["RUN_WORKER_IN_PROCESS"] = "false"
os.environ["HOSTED_MODEL_ENABLED"] = "false"
os.environ["OLLAMA_MARKET_MODEL"] = ""
os.environ["OLLAMA_SKEPTIC_MODEL"] = ""
os.environ["OLLAMA_BASE_URL"] = "http://127.0.0.1:9"


@pytest.fixture(scope="session")
def seed():
    from venture_os.seed import load_seed

    return load_seed()


@pytest.fixture(scope="session")
def engine():
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import create_engine, text

    eng = create_engine(TEST_DB)
    try:
        with eng.connect() as c:
            c.execute(text("SELECT 1"))
    except Exception:
        pytest.skip("PostgreSQL test database not available")
    with eng.begin() as c:
        c.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
    cfg = Config(str(ROOT / "apps/api/alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "apps/api/alembic"))
    cfg.set_main_option("sqlalchemy.url", TEST_DB)
    command.upgrade(cfg, "head")
    from venture_os.db import session

    session.get_engine.cache_clear()
    return eng


@pytest.fixture()
def client(engine, seed):
    from fastapi.testclient import TestClient

    from venture_os.db import store
    from venture_os.main import app

    with engine.begin() as conn:
        store.reset_workspace(conn)
        store.seed_from_fixture(conn, seed)
    with TestClient(app) as c:
        yield c
