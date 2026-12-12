"""Start the API for browser E2E against an isolated, freshly seeded test database."""

import json
import os
import sys
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault(
    "DATABASE_URL",
    os.environ.get("E2E_DATABASE_URL", "postgresql+psycopg://venture:venture@127.0.0.1:5432/venture_os_e2e"),
)
sys.path.insert(0, str(ROOT / "apps/api/src"))

import httpx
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
from venture_os.providers import worldbank
from venture_os.seed import load_seed

fixture = json.loads((ROOT / "packages/fixtures/sources/worldbank_wdi_us_bd.json").read_text())
responses = {part["response"][1][0]["indicator"]["id"]: part["response"] for part in fixture["raw"]}
fetch_indicators = worldbank.fetch_indicators


def replay_indicator(request: httpx.Request) -> httpx.Response:
    path = request.url.path.split("/")
    archived = responses.get(path[-1])
    if archived is None:
        return httpx.Response(404)
    meta, rows = archived
    countries = set(path[-3].split(";"))
    selected = [row for row in rows if row["countryiso3code"] in countries]
    return httpx.Response(200, json=[{**meta, "total": len(selected)}, selected])


def fetch_fixture(countries: list[str], codes: list[str] | None = None) -> dict:
    # Exercise the adapter, worker, and persistence without waiting for the upstream service.
    with httpx.Client(transport=httpx.MockTransport(replay_indicator)) as client:
        result = fetch_indicators(countries, codes, client)
    return {**result, "retrieved_at": fixture["retrieved_at"]}


with eng.begin() as c:
    store.seed_from_fixture(c, load_seed())
with patch.object(worldbank, "fetch_indicators", fetch_fixture):
    uvicorn.run("venture_os.main:app", host="127.0.0.1", port=8000, log_level="warning")
