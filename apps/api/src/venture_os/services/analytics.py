"""DuckDB analytical read models.

PostgreSQL stays authoritative. A refresh copies bounded, read-only views into a fresh DuckDB file and
atomically swaps it in, so there is only ever one writer. Queries are a fixed allowlist: no SQL from users
or models is ever executed.
"""

from __future__ import annotations

import os
import tempfile
import threading
from decimal import Decimal
from pathlib import Path
from typing import Any

import duckdb
from sqlalchemy import text
from sqlalchemy.engine import Engine

_WRITE_LOCK = threading.Lock()

QUERIES: dict[str, str] = {
    "indicator_comparison": (
        "SELECT indicator, country, period, value, unit FROM observations "
        "QUALIFY row_number() OVER (PARTITION BY indicator, country ORDER BY retrieved_at DESC) = 1 "
        "ORDER BY indicator, country"
    ),
    "claim_states": "SELECT venture_id, state, count(*) AS n FROM claims GROUP BY venture_id, state ORDER BY venture_id, state",
    "material_support": (
        "SELECT venture_id, count(*) FILTER (WHERE material) AS material, "
        "count(*) FILTER (WHERE material AND state IN ('VERIFIED','ESTIMATED')) AS supported FROM claims GROUP BY venture_id ORDER BY venture_id"
    ),
    "scenario_versions": "SELECT venture_id, name, max(version) AS latest_version, count(*) AS versions FROM scenarios GROUP BY venture_id, name ORDER BY venture_id, name",
}

_SOURCES = {
    "observations": "SELECT o.indicator, o.country, o.period, o.value::text AS value, o.unit, s.retrieved_at FROM economic_observations o JOIN source_snapshots s ON s.id = o.snapshot_id",
    "claims": "SELECT id, venture_id, state, kind, material, critical FROM claims",
    "scenarios": "SELECT id, venture_id, name, version, engine_version, created_at FROM scenarios",
}
_DDL = {
    "observations": "CREATE TABLE observations (indicator VARCHAR, country VARCHAR, period VARCHAR, value DECIMAL(38,18), unit VARCHAR, retrieved_at TIMESTAMPTZ)",
    "claims": "CREATE TABLE claims (id VARCHAR, venture_id VARCHAR, state VARCHAR, kind VARCHAR, material BOOLEAN, critical BOOLEAN)",
    "scenarios": "CREATE TABLE scenarios (id VARCHAR, venture_id VARCHAR, name VARCHAR, version INTEGER, engine_version VARCHAR, created_at TIMESTAMPTZ)",
}


def refresh(engine: Engine, path: str | Path) -> dict[str, int]:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    counts: dict[str, int] = {}
    with _WRITE_LOCK:
        fd, tmp = tempfile.mkstemp(suffix=".duckdb", dir=path.parent)
        os.close(fd)
        os.unlink(tmp)
        con = duckdb.connect(tmp)
        try:
            with engine.connect() as pg:
                for table, sql in _SOURCES.items():
                    rows = [tuple(r) for r in pg.execute(text(sql))]
                    con.execute(_DDL[table])
                    if rows:
                        placeholders = ",".join("?" for _ in rows[0])
                        con.executemany(f"INSERT INTO {table} VALUES ({placeholders})", rows)  # noqa: S608 - fixed tables
                    counts[table] = len(rows)
        finally:
            con.close()
        os.replace(tmp, path)
    return counts


def run(path: str | Path, name: str) -> list[dict[str, Any]]:
    if name not in QUERIES:
        raise KeyError(name)
    con = duckdb.connect(str(path), read_only=True)
    try:
        cur = con.execute(QUERIES[name])
        cols = [d[0] for d in cur.description]
        out = []
        for row in cur.fetchall():
            out.append(
                {
                    c: (str(v) if isinstance(v, Decimal) else v.isoformat() if hasattr(v, "isoformat") else v)
                    for c, v in zip(cols, row, strict=True)
                }
            )
        return out
    finally:
        con.close()
