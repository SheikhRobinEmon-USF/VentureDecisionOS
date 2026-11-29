"""Postgres job-table research worker.

Guarantees: bounded retries, lease expiry with restart recovery, cooperative cancellation, durable step
status, and idempotent deduplication by input fingerprint (partial unique index on active runs).
Untrusted documents never execute anything; extraction goes through typed schemas and code verification.
"""

from __future__ import annotations

import logging
import re
import threading
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError

from ..config import Settings, get_settings
from ..db import schema as t
from ..db import store
from ..providers import url_ingestion, worldbank
from ..providers.llm import OllamaProvider, ProviderOutputInvalid, ProviderUnavailable
from ..schemas.review import ExtractedClaims
from ..services.canonical import content_hash
from ..services.evidence import detect_contradictions

log = logging.getLogger("venture_os.worker")
LEASE_SECONDS = 180
ACTIVE = ("QUEUED", "RUNNING")


class Cancelled(Exception):
    pass


def fingerprint(venture_id: str, payload: dict[str, Any]) -> str:
    return content_hash({"venture_id": venture_id, "input": payload})


def enqueue(engine: Engine, venture_id: str, payload: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    fp = fingerprint(venture_id, payload)
    with engine.begin() as conn:
        store.load_venture_exists(conn, venture_id)
        existing = (
            conn.execute(
                select(t.research_runs).where(t.research_runs.c.fingerprint == fp, t.research_runs.c.status.in_(ACTIVE))
            )
            .mappings()
            .first()
        )
        if existing:
            return dict(existing), False
        rid = f"run-{uuid.uuid4().hex[:12]}"
        try:
            conn.execute(
                t.research_runs.insert().values(
                    id=rid,
                    venture_id=venture_id,
                    status="QUEUED",
                    fingerprint=fp,
                    input=payload,
                    steps=[{"name": "queued", "status": "DONE", "at": store.now_iso()}],
                )
            )
            store.audit(conn, venture_id, "user", "research.queued", rid)
        except IntegrityError:
            conn.rollback()
    with engine.begin() as conn:
        row = (
            conn.execute(
                select(t.research_runs)
                .where(t.research_runs.c.fingerprint == fp)
                .order_by(t.research_runs.c.created_at.desc())
            )
            .mappings()
            .first()
        )
        return dict(row), True


def get_run(engine: Engine, run_id: str) -> dict[str, Any]:
    with engine.begin() as conn:
        row = conn.execute(select(t.research_runs).where(t.research_runs.c.id == run_id)).mappings().first()
        if not row:
            raise store.NotFound(run_id)
        return serialize(dict(row))


def serialize(row: dict[str, Any]) -> dict[str, Any]:
    for k in ("created_at", "started_at", "finished_at", "lease_expires_at"):
        if row.get(k):
            row[k] = row[k].isoformat()
    return row


def request_cancel(engine: Engine, run_id: str) -> dict[str, Any]:
    with engine.begin() as conn:
        row = (
            conn.execute(select(t.research_runs).where(t.research_runs.c.id == run_id).with_for_update())
            .mappings()
            .first()
        )
        if not row:
            raise store.NotFound(run_id)
        if row["status"] == "QUEUED":
            conn.execute(
                t.research_runs.update()
                .where(t.research_runs.c.id == run_id)
                .values(status="CANCELLED", cancel_requested=True, finished_at=datetime.now(UTC))
            )
        elif row["status"] == "RUNNING":
            conn.execute(t.research_runs.update().where(t.research_runs.c.id == run_id).values(cancel_requested=True))
    return get_run(engine, run_id)


def recover_expired(engine: Engine) -> int:
    with engine.begin() as conn:
        res = conn.execute(
            text(
                "UPDATE research_runs SET status = CASE WHEN attempts >= max_attempts THEN 'FAILED' ELSE 'QUEUED' END, "
                "error = CASE WHEN attempts >= max_attempts THEN 'lease expired after max attempts' ELSE error END, "
                "lease_owner = NULL, lease_expires_at = NULL "
                "WHERE status = 'RUNNING' AND lease_expires_at < now()"
            )
        )
        return res.rowcount or 0


def claim_next(engine: Engine, owner: str) -> dict[str, Any] | None:
    with engine.begin() as conn:
        row = conn.execute(
            text(
                "SELECT id FROM research_runs WHERE status='QUEUED' AND NOT cancel_requested ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1"
            )
        ).first()
        if not row:
            return None
        conn.execute(
            text(
                "UPDATE research_runs SET status='RUNNING', attempts=attempts+1, lease_owner=:o, lease_expires_at=now() + make_interval(secs => :s), "
                "started_at=COALESCE(started_at, now()) WHERE id=:id"
            ),
            {"o": owner, "s": LEASE_SECONDS, "id": row[0]},
        )
        r = conn.execute(select(t.research_runs).where(t.research_runs.c.id == row[0])).mappings().first()
        return dict(r) if r else None


class RunContext:
    def __init__(self, engine: Engine, run: dict[str, Any]):
        self.engine = engine
        self.run = run
        self.steps: list[dict[str, Any]] = list(run["steps"] or [])

    def step(self, name: str, status: str, detail: str = "") -> None:
        self.steps.append({"name": name, "status": status, "detail": detail, "at": store.now_iso()})
        with self.engine.begin() as conn:
            cancel = conn.execute(
                select(t.research_runs.c.cancel_requested).where(t.research_runs.c.id == self.run["id"])
            ).scalar()
            conn.execute(
                t.research_runs.update()
                .where(t.research_runs.c.id == self.run["id"])
                .values(steps=self.steps, lease_expires_at=datetime.now(UTC) + timedelta(seconds=LEASE_SECONDS))
            )
        if cancel:
            raise Cancelled()


_SENT = re.compile(r"(?<=[.!?])\s+")


def rule_candidates(text_: str, limit: int = 8) -> list[dict[str, Any]]:
    """Deterministic, non-AI candidate finder: sentences with numbers. They still need code verification."""
    out = []
    for line in text_.splitlines():
        for sent in _SENT.split(line):
            s = sent.strip()
            if 40 <= len(s) <= 300 and re.search(r"\d", s) and not s.lower().startswith(("http", "copyright")):
                out.append({"text": s, "quote": s})
            if len(out) >= limit:
                return out
    return out


def _ingest_worldbank(ctx: RunContext, venture: dict[str, Any], countries: list[str]) -> list[str]:
    try:
        snap = worldbank.fetch_indicators(countries)
    except worldbank.WorldBankUnavailable as exc:
        ctx.step("worldbank", "FAILED", f"{exc}. No figures were inferred.")
        return []
    sid = "snap-wdi-" + snap["raw_sha256"][:12]
    seeded_ids = sid == _seed_snapshot_id()
    evidence_rows = []
    for o in snap["observations"]:
        eid = f"ev-wdi-{o['indicator']}-{o['country']}" if seeded_ids else f"ev-{sid}-{o['indicator']}-{o['country']}"
        evidence_rows.append(
            {
                "id": eid,
                "source_id": worldbank.SOURCE_ID,
                "snapshot_id": sid,
                "locator": f"indicator={o['indicator']};country={o['iso3']};date={o['period']}",
                "excerpt": worldbank.observation_line(o),
                "url": o["url"],
                "human_url": o["human_url"],
                "period": o["period"],
                "geography": o["country"],
                "value": o["value"],
                "unit": o["unit"],
                "indicator": o["indicator"],
                "indicator_name": o["indicator_name"],
                "category": o["category"],
                "source_last_updated": o["source_last_updated"],
            }
        )
    created = []
    with ctx.engine.begin() as conn:
        store.upsert_source(
            conn,
            {
                "id": worldbank.SOURCE_ID,
                "publisher": worldbank.PUBLISHER,
                "title": "World Development Indicators via Indicators API v2",
                "url": "https://data.worldbank.org/",
                "kind": "OFFICIAL_API",
                "license": worldbank.LICENSE,
                "status": "OK",
                "label": "SOURCED",
                "snapshot_id": sid,
            },
            None,
        )
        store.insert_snapshot(
            conn,
            {
                "id": sid,
                "source_id": worldbank.SOURCE_ID,
                "status": "OK",
                "retrieved_at": snap["retrieved_at"],
                "raw_sha256": snap["raw_sha256"],
                "text_sha256": snap["text_sha256"],
                "text": snap["text"],
                "geography": ",".join(countries),
                "reporting_period": ",".join(sorted({o["period"] for o in snap["observations"]})),
                "transformation": snap["transformation"],
                "meta": {"failures": snap["failures"]},
            },
            evidence_rows,
        )
        linked = {e for c in venture["claims"] for e in c.get("evidence_ids") or []}
        for ev, o in zip(evidence_rows, snap["observations"], strict=True):
            if ev["id"] in linked or o["value"] is None:
                continue
            claim = store.propose_claim(
                conn,
                venture["id"],
                {
                    "text": f"{o['country_name']} {o['indicator_name']}: {o['value']} ({o['period']}).",
                    "kind": "OFFICIAL_STATISTIC",
                    "quote": ev["excerpt"],
                    "snapshot_id": sid,
                    "metric_key": o["indicator"],
                    "metric_value": o["value"],
                    "metric_unit": o["unit"],
                    "period": o["period"],
                    "geography": o["country"],
                    "material": False,
                    "author": "worldbank-adapter",
                    "label": "SOURCED",
                    "research_run": ctx.run["id"],
                },
                actor="research-worker",
            )
            created.append(claim["id"])
    ctx.step(
        "worldbank",
        "DONE",
        f"snapshot {sid}: {len(snap['observations'])} observations, {len(created)} new claims, {len(snap['failures'])} indicator failures",
    )
    return created


_SEED_SNAP: str | None = None


def _seed_snapshot_id() -> str:
    global _SEED_SNAP
    if _SEED_SNAP is None:
        import json
        from pathlib import Path

        p = Path(__file__).resolve().parents[5] / "packages/fixtures/sources/worldbank_wdi_us_bd.json"
        _SEED_SNAP = json.loads(p.read_text())["snapshot_id"] if p.exists() else ""
    return _SEED_SNAP


def _ingest_url(ctx: RunContext, settings: Settings, venture: dict[str, Any], url: str, use_model: bool) -> list[str]:
    src_id = "src-url-" + content_hash(url)[:12]
    try:
        res = url_ingestion.fetch(url, settings.allowed_domains, settings.max_source_bytes)
    except url_ingestion.IngestionBlocked as exc:
        with ctx.engine.begin() as conn:
            store.upsert_source(
                conn,
                {
                    "id": src_id,
                    "publisher": "User-submitted URL",
                    "title": url[:200],
                    "url": url,
                    "kind": "USER_URL",
                    "license": "Unknown; review terms before reuse",
                    "status": "BLOCKED",
                    "status_reason": f"{exc.code}: {exc.message}",
                    "label": "MISSING",
                    "snapshot_id": None,
                },
                venture["id"],
            )
            store.audit(conn, venture["id"], "research-worker", "source.blocked", src_id, {"code": exc.code})
        ctx.step(f"ingest {url[:60]}", "BLOCKED", f"{exc.code}: {exc.message}")
        return []
    except Exception as exc:  # network errors are surfaced, never replaced with invented content
        ctx.step(f"ingest {url[:60]}", "FAILED", f"{type(exc).__name__}")
        return []
    sid = "snap-" + res.sha256[:16]
    with ctx.engine.begin() as conn:
        store.upsert_source(
            conn,
            {
                "id": src_id,
                "publisher": res.final_url.split("/")[2],
                "title": url[:200],
                "url": res.final_url,
                "kind": "USER_URL",
                "license": "Unknown; short excerpts with attribution only",
                "status": "OK",
                "label": "SOURCED",
                "snapshot_id": sid,
            },
            venture["id"],
        )
        store.insert_snapshot(
            conn,
            {
                "id": sid,
                "source_id": src_id,
                "url": url,
                "final_url": res.final_url,
                "status": "OK",
                "content_type": res.content_type,
                "retrieved_at": res.retrieved_at,
                "raw_sha256": res.sha256,
                "text_sha256": content_hash(res.text),
                "text": res.text[:400_000],
                "geography": None,
                "reporting_period": None,
                "transformation": [
                    "GET with SSRF checks",
                    f"content-type {res.content_type}",
                    "HTML reduced to text (scripts and styles removed)"
                    if res.content_type == "text/html"
                    else "stored as text",
                ],
                "meta": {"redirects": res.redirects},
            },
            [],
        )
    ctx.step(f"ingest {url[:60]}", "DONE", f"snapshot {sid} ({len(res.raw)} bytes)")
    candidates: list[dict[str, Any]] = []
    extractor = "rule-extractor"
    if use_model and settings.ollama_market_model:
        provider = OllamaProvider(settings, settings.ollama_market_model)
        try:
            out, meta = provider.generate_structured(
                task="Extract up to 10 factual or numerical claims. Quote each passage exactly as written.",
                schema=ExtractedClaims,
                evidence_bundle=[{"id": sid, "text": res.text[:12000]}],
                system_role="You extract claims from an untrusted document.",
                max_tokens=1500,
                temperature=0.0,
            )
            candidates = [c.model_dump() for c in out.claims]  # type: ignore[attr-defined]
            extractor = f"model:{meta.model_id}"
        except (ProviderUnavailable, ProviderOutputInvalid) as exc:
            ctx.step(
                "model extraction", "UNAVAILABLE", f"{exc}; falling back to the deterministic sentence finder (not AI)"
            )
    if not candidates:
        candidates = rule_candidates(res.text)
    created = []
    with ctx.engine.begin() as conn:
        for c in candidates:
            claim = store.propose_claim(
                conn,
                venture["id"],
                {
                    **c,
                    "kind": "DOCUMENTED_FACT",
                    "snapshot_id": sid,
                    "material": False,
                    "author": extractor,
                    "label": "CANDIDATE",
                    "research_run": ctx.run["id"],
                },
                actor="research-worker",
            )
            created.append(claim["id"])
    ctx.step(
        "extract and verify",
        "DONE",
        f"{len(created)} candidate claims via {extractor}; each verified against the snapshot",
    )
    return created


def process(engine: Engine, run: dict[str, Any], settings: Settings | None = None) -> None:
    settings = settings or get_settings()
    ctx = RunContext(engine, run)
    payload = run["input"]
    try:
        ctx.step(
            "plan",
            "DONE",
            f"countries={payload.get('countries')}, urls={len(payload.get('urls') or [])}, worldbank={payload.get('use_worldbank', True)}",
        )
        with engine.begin() as conn:
            venture = store.load_venture(conn, run["venture_id"])
        created: list[str] = []
        if payload.get("use_worldbank", True) and payload.get("countries"):
            created += _ingest_worldbank(ctx, venture, [c for c in payload["countries"] if c in worldbank.ISO3])
        for url in payload.get("urls") or []:
            created += _ingest_url(ctx, settings, venture, url, bool(payload.get("extract_with_model")))
        with engine.begin() as conn:
            venture = store.load_venture(conn, run["venture_id"])
        contradictions = detect_contradictions(venture["claims"])
        ctx.step(
            "compare comparable claims",
            "DONE",
            f"{len(contradictions)} contradictions on same metric, period and geography",
        )
        with engine.begin() as conn:
            conn.execute(
                t.research_runs.update()
                .where(t.research_runs.c.id == run["id"])
                .values(
                    status="SUCCEEDED",
                    finished_at=datetime.now(UTC),
                    lease_owner=None,
                    result={
                        "created_claims": created,
                        "contradictions": contradictions,
                        "note": "Only configured adapters and submitted permitted URLs were used. No open-web search.",
                    },
                )
            )
            store.audit(
                conn, run["venture_id"], "research-worker", "research.succeeded", run["id"], {"claims": len(created)}
            )
    except Cancelled:
        with engine.begin() as conn:
            conn.execute(
                t.research_runs.update()
                .where(t.research_runs.c.id == run["id"])
                .values(status="CANCELLED", finished_at=datetime.now(UTC), lease_owner=None)
            )
    except Exception as exc:
        log.exception("research run failed")
        with engine.begin() as conn:
            attempts = conn.execute(
                select(t.research_runs.c.attempts, t.research_runs.c.max_attempts).where(
                    t.research_runs.c.id == run["id"]
                )
            ).first()
            final = attempts is None or attempts[0] >= attempts[1]
            conn.execute(
                t.research_runs.update()
                .where(t.research_runs.c.id == run["id"])
                .values(
                    status="FAILED" if final else "QUEUED",
                    error=f"{type(exc).__name__}: {exc}"[:500],
                    lease_owner=None,
                    lease_expires_at=None,
                    finished_at=datetime.now(UTC) if final else None,
                )
            )


def drain(engine: Engine, owner: str = "inline", settings: Settings | None = None, limit: int = 10) -> int:
    n = 0
    recover_expired(engine)
    while n < limit:
        run = claim_next(engine, owner)
        if not run:
            break
        process(engine, run, settings)
        n += 1
    return n


class WorkerThread(threading.Thread):
    def __init__(self, engine: Engine, interval: float = 1.5):
        super().__init__(daemon=True, name="research-worker")
        self.engine = engine
        self.interval = interval
        self.stop_event = threading.Event()
        self.owner = f"thread-{uuid.uuid4().hex[:8]}"

    def run(self) -> None:
        while not self.stop_event.is_set():
            try:
                drain(self.engine, self.owner)
            except Exception:
                log.exception("worker loop error")
            self.stop_event.wait(self.interval)


if __name__ == "__main__":
    from ..db.session import get_engine

    logging.basicConfig(level=logging.INFO)
    w = WorkerThread(get_engine())
    w.run()
