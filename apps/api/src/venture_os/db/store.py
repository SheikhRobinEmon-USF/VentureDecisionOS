"""Persistence for venture aggregates. Returns the same JSON shape as the pinned seed fixtures, so the
web client can use one type for the local API and the static demo."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.engine import Connection

from ..services.canonical import content_hash
from ..services.economics import ENGINE_VERSION, run_scenario
from ..services.evidence import verify_claim
from ..services.forecasts import event_definition, lock_version
from ..services.validation_dependencies import check_transition, validate_graph
from . import schema as t


class NotFound(LookupError):
    pass


class Conflict(RuntimeError):
    pass


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:12]}"


def audit(
    conn: Connection, venture_id: str | None, actor: str, action: str, ref: str | None, detail: dict | None = None
) -> None:
    conn.execute(
        t.audit_log.insert().values(venture_id=venture_id, actor=actor, action=action, ref=ref, detail=detail or {})
    )


VENTURE_DATA_KEYS = (
    "fictional_note",
    "idea",
    "industry",
    "problem",
    "buyer",
    "countries",
    "primary_country",
    "stage",
    "budget",
    "constraints",
    "competitors",
    "segments",
    "swot",
    "market_model",
    "rubric_answers",
    "flags",
    "stage_threshold",
)


# ------------------------------------------------------------------ snapshots and sources
def insert_snapshot(conn: Connection, snap: dict[str, Any], evidence_rows: list[dict[str, Any]] | None = None) -> None:
    exists = conn.execute(select(t.source_snapshots.c.id).where(t.source_snapshots.c.id == snap["id"])).first()
    if exists:
        return
    conn.execute(
        t.source_snapshots.insert().values(
            id=snap["id"],
            source_id=snap["source_id"],
            url=snap.get("url"),
            final_url=snap.get("final_url"),
            status=snap.get("status", "OK"),
            error_code=snap.get("error_code"),
            content_type=snap.get("content_type"),
            retrieved_at=snap["retrieved_at"],
            raw_sha256=snap.get("raw_sha256"),
            text_sha256=snap.get("text_sha256"),
            text=snap.get("text") or "",
            geography=snap.get("geography"),
            reporting_period=snap.get("reporting_period"),
            transformation=snap.get("transformation") or [],
            meta=snap.get("meta") or {},
        )
    )
    for ev in evidence_rows or []:
        conn.execute(
            t.evidence.insert().values(
                id=ev["id"],
                snapshot_id=snap["id"],
                source_id=ev["source_id"],
                locator=ev["locator"],
                excerpt=ev["excerpt"],
                data=ev,
            )
        )
        if ev.get("indicator") and ev.get("geography") and ev.get("period"):
            conn.execute(
                t.economic_observations.insert().values(
                    snapshot_id=snap["id"],
                    evidence_id=ev["id"],
                    indicator=ev["indicator"],
                    country=ev["geography"],
                    period=ev["period"],
                    value=ev.get("value"),
                    unit=ev.get("unit") or "",
                    source_last_updated=ev.get("source_last_updated"),
                )
            )


def upsert_source(conn: Connection, src: dict[str, Any], venture_id: str | None) -> None:
    exists = conn.execute(select(t.sources.c.id).where(t.sources.c.id == src["id"])).first()
    values = {
        k: src.get(k)
        for k in (
            "publisher",
            "title",
            "url",
            "kind",
            "license",
            "status",
            "status_reason",
            "label",
            "snapshot_id",
            "locator",
        )
    }
    values["retrieved_at"] = datetime.fromisoformat(src["retrieved_at"]) if src.get("retrieved_at") else None
    if exists:
        conn.execute(t.sources.update().where(t.sources.c.id == src["id"]).values(**values))
    else:
        conn.execute(t.sources.insert().values(id=src["id"], venture_id=venture_id, **values))


def get_snapshot(conn: Connection, snapshot_id: str) -> dict[str, Any]:
    row = conn.execute(select(t.source_snapshots).where(t.source_snapshots.c.id == snapshot_id)).mappings().first()
    if not row:
        raise NotFound(snapshot_id)
    out = dict(row)
    out["retrieved_at"] = out["retrieved_at"].isoformat()
    return out


def evidence_for(conn: Connection, ids: list[str]) -> list[dict[str, Any]]:
    if not ids:
        return []
    rows = conn.execute(select(t.evidence.c.data).where(t.evidence.c.id.in_(ids))).scalars().all()
    return list(rows)


def evidence_capture_dates(conn: Connection, ids: list[str]) -> list[dict[str, Any]]:
    if not ids:
        return []
    statement = (
        select(t.evidence.c.data, t.source_snapshots.c.retrieved_at)
        .join(t.source_snapshots, t.evidence.c.snapshot_id == t.source_snapshots.c.id)
        .where(t.evidence.c.id.in_(ids))
    )
    return [{**data, "retrieved_at": stamp.astimezone(UTC).isoformat()} for data, stamp in conn.execute(statement)]


def all_evidence(conn: Connection) -> list[dict[str, Any]]:
    return list(conn.execute(select(t.evidence.c.data).order_by(t.evidence.c.id)).scalars().all())


# ------------------------------------------------------------------ ventures
def create_venture(
    conn: Connection,
    payload: dict[str, Any],
    *,
    venture_id: str | None = None,
    label: str = "USER_ENTERED",
    actor: str = "user",
) -> str:
    vid = venture_id or new_id("v")
    data = {k: payload.get(k) for k in VENTURE_DATA_KEYS if k in payload}
    data.setdefault("competitors", [])
    data.setdefault("segments", [])
    data.setdefault("swot", {"strengths": [], "weaknesses": [], "opportunities": [], "threats": []})
    data.setdefault(
        "market_model",
        {
            "method": "bottom-up",
            "formula": "eligible buyers x annual relevant spend x adoption",
            "inputs": [],
            "adoption_scenarios": [],
            "status": "NOT_ESTABLISHED",
            "note": "No inputs yet. No market size is asserted.",
        },
    )
    data.setdefault("rubric_answers", {})
    data.setdefault("flags", [])
    data.setdefault("stage_threshold", "70")
    data.setdefault("constraints", [])
    conn.execute(t.ventures.insert().values(id=vid, name=payload["name"], label=label, data=data))
    audit(conn, vid, actor, "venture.created", vid)
    return vid


def update_venture(
    conn: Connection, vid: str, patch: dict[str, Any], expected_revision: int | None, actor: str = "user"
) -> int:
    row = conn.execute(select(t.ventures).where(t.ventures.c.id == vid).with_for_update()).mappings().first()
    if not row:
        raise NotFound(vid)
    if expected_revision is not None and row["revision"] != expected_revision:
        raise Conflict(f"venture changed (revision {row['revision']}); reload before editing")
    data = dict(row["data"])
    for k, v in patch.items():
        if k in VENTURE_DATA_KEYS:
            data[k] = v
    name = patch.get("name", row["name"])
    rev = row["revision"] + 1
    conn.execute(
        t.ventures.update()
        .where(t.ventures.c.id == vid)
        .values(data=data, name=name, revision=rev, updated_at=datetime.now(UTC))
    )
    audit(conn, vid, actor, "venture.updated", vid, {"fields": sorted(patch)})
    return rev


def list_ventures(conn: Connection) -> list[dict[str, Any]]:
    rows = conn.execute(select(t.ventures).order_by(t.ventures.c.created_at, t.ventures.c.id)).mappings().all()
    return [
        {
            "id": r["id"],
            "name": r["name"],
            "label": r["label"],
            "idea": r["data"].get("idea"),
            "industry": r["data"].get("industry"),
            "countries": r["data"].get("countries") or [],
            "stage": r["data"].get("stage"),
            "created_at": r["created_at"].isoformat(),
            "revision": r["revision"],
        }
        for r in rows
    ]


def load_venture(conn: Connection, vid: str) -> dict[str, Any]:
    row = conn.execute(select(t.ventures).where(t.ventures.c.id == vid)).mappings().first()
    if not row:
        raise NotFound(vid)
    v: dict[str, Any] = {
        "id": row["id"],
        "name": row["name"],
        "label": row["label"],
        "revision": row["revision"],
        "created_at": row["created_at"].isoformat(),
        **row["data"],
    }
    v["claims"] = [
        c
        for c in conn.execute(
            select(t.claims.c.data).where(t.claims.c.venture_id == vid).order_by(t.claims.c.created_at, t.claims.c.id)
        ).scalars()
    ]
    src_rows = (
        conn.execute(
            select(t.sources)
            .where((t.sources.c.venture_id == vid) | (t.sources.c.venture_id.is_(None)))
            .order_by(t.sources.c.id)
        )
        .mappings()
        .all()
    )
    snap_meta = {
        r["id"]: r
        for r in conn.execute(
            select(
                t.source_snapshots.c.id,
                t.source_snapshots.c.retrieved_at,
                t.source_snapshots.c.raw_sha256,
                t.source_snapshots.c.text_sha256,
                t.source_snapshots.c.transformation,
            )
        ).mappings()
    }
    sources = []
    for s in src_rows:
        d = {
            k: s[k]
            for k in (
                "id",
                "publisher",
                "title",
                "url",
                "kind",
                "license",
                "status",
                "status_reason",
                "label",
                "snapshot_id",
            )
        }
        m = snap_meta.get(s["snapshot_id"]) if s["snapshot_id"] else None
        retrieved_at = m["retrieved_at"] if m else s["retrieved_at"]
        d["retrieved_at"] = retrieved_at.isoformat() if retrieved_at else None
        if s["locator"]:
            d["locator"] = s["locator"]
        if m:
            d.update(raw_sha256=m["raw_sha256"], text_sha256=m["text_sha256"], transformation=m["transformation"])
        sources.append(d)
    v["sources"] = sources
    v["scenarios"] = [
        s
        for s in conn.execute(
            select(t.scenarios.c.data)
            .where(t.scenarios.c.venture_id == vid)
            .order_by(t.scenarios.c.created_at, t.scenarios.c.id)
        ).scalars()
    ]
    v["experiments"] = [
        e
        for e in conn.execute(
            select(t.experiments.c.data)
            .where(t.experiments.c.venture_id == vid)
            .order_by(t.experiments.c.created_at, t.experiments.c.id)
        ).scalars()
    ]
    forecasts = []
    for ev in conn.execute(
        select(t.forecast_events)
        .where(t.forecast_events.c.venture_id == vid)
        .order_by(t.forecast_events.c.created_at, t.forecast_events.c.id)
    ).mappings():
        versions = [
            {**p, "version_hash": h}
            for p, h in conn.execute(
                select(t.forecast_versions.c.payload, t.forecast_versions.c.version_hash)
                .where(t.forecast_versions.c.event_id == ev["id"])
                .order_by(t.forecast_versions.c.version_number)
            )
        ]
        outcomes = [
            o
            for o in conn.execute(
                select(t.forecast_outcomes.c.data)
                .where(t.forecast_outcomes.c.event_id == ev["id"])
                .order_by(t.forecast_outcomes.c.recorded_at, t.forecast_outcomes.c.id)
            ).scalars()
        ]
        forecasts.append({"event": ev["definition"], "versions": versions, "outcomes": outcomes})
    v["forecasts"] = forecasts
    v["review_rounds"] = [
        r
        for r in conn.execute(
            select(t.review_rounds.c.data)
            .where(t.review_rounds.c.venture_id == vid)
            .order_by(t.review_rounds.c.round, t.review_rounds.c.created_at)
        ).scalars()
    ]
    v["research_runs"] = [
        {
            "id": r["id"],
            "status": r["status"],
            "mode": r["input"].get("mode", "LIVE_ADAPTERS"),
            "note": (r["result"] or {}).get("note", r["error"] or ""),
            "started_at": r["started_at"].isoformat() if r["started_at"] else None,
            "finished_at": r["finished_at"].isoformat() if r["finished_at"] else None,
            "steps": r["steps"],
        }
        for r in conn.execute(
            select(t.research_runs).where(t.research_runs.c.venture_id == vid).order_by(t.research_runs.c.created_at)
        ).mappings()
    ]
    v["audit"] = [
        {"at": a["at"].isoformat(), "actor": a["actor"], "action": a["action"], "ref": a["ref"]}
        for a in conn.execute(
            select(t.audit_log).where(t.audit_log.c.venture_id == vid).order_by(t.audit_log.c.id)
        ).mappings()
    ]
    latest_manual = conn.execute(
        select(t.decisions.c.manual)
        .where(t.decisions.c.venture_id == vid, t.decisions.c.manual.is_not(None))
        .order_by(t.decisions.c.created_at.desc())
        .limit(1)
    ).scalar()
    v["manual_decision"] = latest_manual
    return v


def delete_venture(conn: Connection, vid: str) -> None:
    conn.execute(text("SET LOCAL vdos.allow_cascade = 'on'"))
    res = conn.execute(t.ventures.delete().where(t.ventures.c.id == vid))
    if res.rowcount == 0:
        raise NotFound(vid)


def reset_workspace(conn: Connection) -> None:
    conn.execute(text("SET LOCAL vdos.allow_cascade = 'on'"))
    for table in (
        "concentration_analyses",
        "research_budget_plans",
        "audit_log",
        "decisions",
        "forecast_outcomes",
        "forecast_versions",
        "forecast_events",
        "experiments",
        "scenarios",
        "review_rounds",
        "research_runs",
        "claims",
        "economic_observations",
        "evidence",
        "source_snapshots",
        "sources",
        "ventures",
    ):
        conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608 - fixed table names


# ------------------------------------------------------------------ claims
def insert_claim(conn: Connection, claim: dict[str, Any]) -> None:
    conn.execute(
        t.claims.insert().values(
            id=claim["id"],
            venture_id=claim["venture_id"],
            version=claim.get("version", 1),
            state=claim["state"],
            kind=claim["kind"],
            material=bool(claim.get("material")),
            critical=bool(claim.get("critical")),
            data=claim,
        )
    )


def propose_claim(conn: Connection, vid: str, proposal: dict[str, Any], actor: str = "user") -> dict[str, Any]:
    load_venture_exists(conn, vid)
    snap = None
    if proposal.get("snapshot_id"):
        snap = get_snapshot(conn, proposal["snapshot_id"])
    claim = {
        "id": new_id("c"),
        "venture_id": vid,
        "text": proposal["text"],
        "kind": proposal.get("kind", "DOCUMENTED_FACT"),
        "quote": proposal.get("quote"),
        "source_ids": [snap["source_id"]] if snap else [],
        "evidence_ids": [],
        "snapshot_id": proposal.get("snapshot_id"),
        "metric_key": proposal.get("metric_key"),
        "metric_value": proposal.get("metric_value"),
        "metric_unit": proposal.get("metric_unit"),
        "period": proposal.get("period"),
        "geography": proposal.get("geography"),
        "material": bool(proposal.get("material", True)),
        "critical": bool(proposal.get("critical", False)),
        "weight": proposal.get("weight", 1),
        "author": proposal.get("author", actor),
        "label": proposal.get("label", "USER_ENTERED"),
        "derivation": proposal.get("derivation"),
        "research_run": proposal.get("research_run"),
        "version": 1,
        "retrieved_at": snap["retrieved_at"] if snap else None,
        "snapshot_hash": snap["text_sha256"] if snap else None,
    }
    if proposal.get("kind") == "HYPOTHESIS":
        claim["label"] = "HYPOTHESIS"
    result = verify_claim(claim, snap)
    claim["state"] = result["state"]
    claim["kind"] = result["kind"] if result["state"] in ("VERIFIED", "HYPOTHESIS", "ESTIMATED") else claim["kind"]
    claim["verification_reasons"] = result["reasons"]
    if result["state"] == "VERIFIED" and snap:
        ev_id = f"ev-{claim['id']}"
        locator = f"snapshot={snap['id']};quote-sha256={content_hash(claim['quote'])[:16]}"
        conn.execute(
            t.evidence.insert().values(
                id=ev_id,
                snapshot_id=snap["id"],
                source_id=snap["source_id"],
                locator=locator,
                excerpt=claim["quote"],
                data={
                    "id": ev_id,
                    "source_id": snap["source_id"],
                    "snapshot_id": snap["id"],
                    "locator": locator,
                    "excerpt": claim["quote"],
                    "url": snap.get("final_url") or snap.get("url"),
                    "period": claim.get("period"),
                    "geography": claim.get("geography"),
                },
            )
        )
        claim["evidence_ids"] = [ev_id]
    insert_claim(conn, claim)
    audit(conn, vid, actor, "claim.proposed", claim["id"], {"state": claim["state"]})
    return claim


def load_venture_exists(conn: Connection, vid: str) -> None:
    if not conn.execute(select(t.ventures.c.id).where(t.ventures.c.id == vid)).first():
        raise NotFound(vid)


# ------------------------------------------------------------------ scenarios
def add_scenario(
    conn: Connection,
    vid: str,
    name: str,
    inputs: dict[str, Any],
    parent_id: str | None,
    actor: str = "user",
    *,
    scenario_id: str | None = None,
    label: str = "USER_ENTERED",
    note: str | None = None,
    created_at: str | None = None,
) -> dict[str, Any]:
    load_venture_exists(conn, vid)
    result = run_scenario(inputs, sensitivity=False)  # validates; raises ScenarioError
    version = 1
    if parent_id:
        parent = conn.execute(
            select(t.scenarios.c.version).where(t.scenarios.c.id == parent_id, t.scenarios.c.venture_id == vid)
        ).scalar()
        if parent is None:
            raise NotFound(parent_id)
        version = (
            conn.execute(
                text("SELECT COALESCE(MAX(version),0)+1 FROM scenarios WHERE venture_id=:v AND name=:n"),
                {"v": vid, "n": name},
            ).scalar()
            or parent + 1
        )
    sid = scenario_id or new_id("s")
    data = {
        "id": sid,
        "name": name,
        "version": version,
        "parent_id": parent_id,
        "created_at": created_at or now_iso(),
        "created_by": actor,
        "label": label,
        "note": note,
        "inputs": inputs,
        "summary": result["summary"],
        "engine_version": ENGINE_VERSION,
    }
    conn.execute(
        t.scenarios.insert().values(
            id=sid,
            venture_id=vid,
            name=name,
            version=version,
            parent_id=parent_id,
            inputs=inputs,
            inputs_hash=content_hash(inputs),
            engine_version=ENGINE_VERSION,
            data=data,
        )
    )
    audit(conn, vid, actor, "scenario.version_saved", sid, {"name": name, "version": version})
    return data


# ------------------------------------------------------------------ experiments
def venture_experiments(conn: Connection, vid: str, lock: bool = False) -> list[dict[str, Any]]:
    statement = (
        select(t.experiments.c.data)
        .where(t.experiments.c.venture_id == vid)
        .order_by(t.experiments.c.created_at, t.experiments.c.id)
    )
    if lock:
        statement = statement.with_for_update()
    return list(conn.execute(statement).scalars())


def add_experiment(
    conn: Connection, vid: str, exp: dict[str, Any], actor: str = "user", *, validate: bool = True
) -> dict[str, Any]:
    load_venture_exists(conn, vid)
    eid = exp.get("id") or new_id("x")
    data = {
        "id": eid,
        "status": exp.get("status", "PROPOSED"),
        "outcome_status": exp.get("outcome_status"),
        "created_at": exp.get("created_at") or now_iso(),
        **{
            k: exp.get(k)
            for k in (
                "title",
                "hypothesis",
                "method",
                "metric",
                "denominator",
                "success_gate",
                "failure_gate",
                "label",
                "note",
            )
        },
        "prerequisite_ids": list(exp.get("prerequisite_ids") or []),
    }
    if validate and data["prerequisite_ids"]:
        validate_graph([*venture_experiments(conn, vid, lock=True), data])  # DependencyError on unknown or cyclic links
    conn.execute(t.experiments.insert().values(id=eid, venture_id=vid, status=data["status"], data=data))
    audit(conn, vid, actor, "experiment.created", eid)
    return data


EXPERIMENT_STATUSES = ("PROPOSED", "PLANNED", "RUNNING", "SUCCEEDED", "FAILED", "INCONCLUSIVE", "ABANDONED")


def update_experiment(
    conn: Connection, vid: str, eid: str, patch: dict[str, Any], actor: str = "user"
) -> dict[str, Any]:
    row = (
        conn.execute(
            select(t.experiments).where(t.experiments.c.id == eid, t.experiments.c.venture_id == vid).with_for_update()
        )
        .mappings()
        .first()
    )
    if not row:
        raise NotFound(eid)
    data = dict(row["data"])
    before_prereqs = list(data.get("prerequisite_ids") or [])
    siblings = [e for e in venture_experiments(conn, vid, lock=True) if e["id"] != eid]
    if "prerequisite_ids" in patch:
        data["prerequisite_ids"] = list(patch["prerequisite_ids"] or [])
        validate_graph([*siblings, data])  # DependencyError: unknown, self, duplicate or circular
    if patch.get("status") and patch["status"] not in EXPERIMENT_STATUSES:
        raise ValueError("unknown experiment status")
    if "status" in patch:
        # PrerequisiteUnmet: a test cannot start before its upstream evidence exists.
        start = check_transition([*siblings, data], eid, patch["status"])
        if start is not None:
            data["start_check"] = {**start, "at": now_iso()}
    for k in ("status", "outcome_status", "success_gate", "failure_gate", "method", "note", "result_note"):
        if k in patch:
            data[k] = patch[k]
    if data["status"] not in EXPERIMENT_STATUSES:
        raise ValueError("unknown experiment status")
    if data["status"] == "SUCCEEDED" and data.get("outcome_status") != "CONFIRMED":
        data["note"] = (data.get("note") or "") + " Success without a CONFIRMED outcome does not count toward BUILD."
    conn.execute(
        t.experiments.update()
        .where(t.experiments.c.id == eid)
        .values(status=data["status"], data=data, updated_at=datetime.now(UTC))
    )
    audit(conn, vid, actor, "experiment.updated", eid, {"status": data["status"]})
    if data.get("prerequisite_ids", []) != before_prereqs:
        audit(
            conn,
            vid,
            actor,
            "experiment.prerequisites_changed",
            eid,
            {"before": before_prereqs, "after": data["prerequisite_ids"]},
        )
    return data


# ------------------------------------------------------------------ forecasts
def create_event(conn: Connection, vid: str, event: dict[str, Any], actor: str = "user") -> dict[str, Any]:
    load_venture_exists(conn, vid)
    ev = {**event, "id": event.get("id") or new_id("ev")}
    definition = event_definition(ev)
    if not all(
        definition[k]
        for k in ("title", "outcome_definition", "denominator", "start_date", "deadline", "evidence_standard")
    ):
        raise ValueError("event needs title, outcome definition, denominator, dates and evidence standard")
    if definition["deadline"] < definition["start_date"]:
        raise ValueError("deadline precedes start date")
    conn.execute(
        t.forecast_events.insert().values(
            id=ev["id"], venture_id=vid, definition=definition, definition_hash=content_hash(definition)
        )
    )
    audit(conn, vid, actor, "forecast.event_defined", ev["id"])
    return definition


def get_event(conn: Connection, event_id: str) -> tuple[str, dict[str, Any], list[dict[str, Any]]]:
    row = conn.execute(select(t.forecast_events).where(t.forecast_events.c.id == event_id)).mappings().first()
    if not row:
        raise NotFound(event_id)
    versions = [
        {**p, "version_hash": h}
        for p, h in conn.execute(
            select(t.forecast_versions.c.payload, t.forecast_versions.c.version_hash)
            .where(t.forecast_versions.c.event_id == event_id)
            .order_by(t.forecast_versions.c.version_number)
        )
    ]
    return row["venture_id"], row["definition"], versions


def lock_forecast(conn: Connection, event_id: str, draft: dict[str, Any], actor: str = "user") -> dict[str, Any]:
    conn.execute(text("SELECT pg_advisory_xact_lock(hashtext(:e))"), {"e": event_id})
    vid, event, prior = get_event(conn, event_id)
    v = lock_version(
        event,
        prior,
        {**draft, "created_by": draft.get("created_by") or actor, "locked_at": draft.get("locked_at") or now_iso()},
    )
    payload = {k: val for k, val in v.items() if k != "version_hash"}
    conn.execute(
        t.forecast_versions.insert().values(
            version_hash=v["version_hash"], event_id=event_id, version_number=v["version_number"], payload=payload
        )
    )
    audit(conn, vid, actor, "forecast.locked", v["version_hash"][:16], {"version": v["version_number"]})
    return v


def record_outcome(conn: Connection, event_id: str, outcome: dict[str, Any], actor: str = "user") -> dict[str, Any]:
    from ..services.forecasts import OUTCOME_STATUSES

    vid, _event, versions = get_event(conn, event_id)
    if not versions:
        raise ValueError("lock a forecast version before recording outcomes")
    if outcome.get("status") not in OUTCOME_STATUSES:
        raise ValueError(f"status must be one of {OUTCOME_STATUSES}")
    oid = new_id("o")
    data = {
        "id": oid,
        "event_id": event_id,
        "status": outcome["status"],
        "recorded_at": now_iso(),
        "recorded_by": actor,
        "note": outcome.get("note") or "",
        "evidence": outcome.get("evidence") or "",
        "illustrative": bool(outcome.get("illustrative", True)),
        "applies_to_version_hash": versions[-1]["version_hash"],
    }
    conn.execute(t.forecast_outcomes.insert().values(id=oid, event_id=event_id, status=data["status"], data=data))
    audit(conn, vid, actor, "forecast.outcome_recorded", oid, {"status": data["status"]})
    return data


# ------------------------------------------------------------------ reviews and decisions
def insert_review_round(conn: Connection, round_: dict[str, Any]) -> None:
    conn.execute(
        t.review_rounds.insert().values(
            id=round_["id"],
            venture_id=round_["venture_id"],
            round=round_["round"],
            fixture_kind=round_["fixture_kind"],
            bundle_hash=round_["bundle_hash"],
            data=round_,
        )
    )
    audit(
        conn,
        round_["venture_id"],
        "review-orchestrator",
        "review.round_saved",
        round_["id"],
        {"kind": round_["fixture_kind"]},
    )


def save_decision(
    conn: Connection,
    vid: str,
    evaluation: dict[str, Any],
    inputs_hash: str,
    manual: dict[str, Any] | None,
    actor: str = "user",
) -> dict[str, Any]:
    did = new_id("d")
    conn.execute(
        t.decisions.insert().values(
            id=did,
            venture_id=vid,
            inputs_hash=inputs_hash,
            recommendation=evaluation["decision"]["recommendation"],
            manual=manual,
            data=evaluation,
        )
    )
    audit(
        conn,
        vid,
        actor,
        "decision.manual_override" if manual else "decision.snapshot",
        did,
        {"recommendation": evaluation["decision"]["recommendation"], "manual": (manual or {}).get("decision")},
    )
    return {
        "id": did,
        "inputs_hash": inputs_hash,
        "recommendation": evaluation["decision"]["recommendation"],
        "manual": manual,
    }


def list_decisions(conn: Connection, vid: str) -> list[dict[str, Any]]:
    return [
        {
            "id": r["id"],
            "created_at": r["created_at"].isoformat(),
            "inputs_hash": r["inputs_hash"],
            "recommendation": r["recommendation"],
            "manual": r["manual"],
        }
        for r in conn.execute(
            select(t.decisions).where(t.decisions.c.venture_id == vid).order_by(t.decisions.c.created_at)
        ).mappings()
    ]


def decision_freshness_inputs(conn: Connection, vid: str) -> list[dict[str, Any]]:
    statement = (
        select(t.decisions.c.id, t.decisions.c.recommendation, t.decisions.c.data)
        .where(t.decisions.c.venture_id == vid)
        .order_by(t.decisions.c.created_at, t.decisions.c.id)
    )
    return [
        {"id": id_, "recommendation": recommendation, "report": data.get("evidence_freshness")}
        for id_, recommendation, data in conn.execute(statement)
    ]


# ------------------------------------------------------------------ research budget plans
def latest_decision_ids(conn: Connection, venture_ids: list[str]) -> dict[str, str | None]:
    out: dict[str, str | None] = dict.fromkeys(venture_ids)
    if not venture_ids:
        return out
    statement = (
        select(t.decisions.c.venture_id, t.decisions.c.id)
        .where(t.decisions.c.venture_id.in_(venture_ids))
        .order_by(t.decisions.c.created_at, t.decisions.c.id)
    )
    for vid, did in conn.execute(statement):
        out[vid] = did  # ordered ascending, so the last one wins
    return out


def save_budget_plan(
    conn: Connection, request: dict[str, Any], result: dict[str, Any], label: str, actor: str = "user"
) -> dict[str, Any]:
    pid = new_id("bp")
    inputs_hash = content_hash(request)
    conn.execute(
        t.research_budget_plans.insert().values(
            id=pid,
            label=label,
            currency=result["currency"],
            venture_ids=result["venture_ids"],
            inputs_hash=inputs_hash,
            planner_version=result["planner_version"],
            request=request,
            result=result,
        )
    )
    created = conn.execute(
        select(t.research_budget_plans.c.created_at).where(t.research_budget_plans.c.id == pid)
    ).scalar_one()
    for vid in result["venture_ids"]:
        audit(
            conn,
            vid,
            actor,
            "research_budget.plan_saved",
            pid,
            {"selected": [s["id"] for s in result["selected"] if s["venture_id"] == vid]},
        )
    return {
        "id": pid,
        "label": label,
        "created_at": created.isoformat(),
        "inputs_hash": inputs_hash,
        "request": request,
        "result": result,
    }


def list_budget_plans(conn: Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        select(t.research_budget_plans).order_by(
            t.research_budget_plans.c.created_at.desc(), t.research_budget_plans.c.id.desc()
        )
    ).mappings()
    return [
        {
            "id": r["id"],
            "label": r["label"],
            "created_at": r["created_at"].isoformat(),
            "inputs_hash": r["inputs_hash"],
            "request": r["request"],
            "result": r["result"],
        }
        for r in rows
    ]


# ------------------------------------------------------------------ seed
def refresh_seed_comparison(conn: Connection, row: Any, fixture: dict[str, Any]) -> None:
    competitors = fixture["competitors"]
    if (
        row["label"] != "SEEDED_FICTIONAL"
        or not any(c["label"] == "VENDOR_DOCUMENTED" for c in competitors)
        or row["data"].get("competitors") == competitors
    ):
        return
    claim_ids = {cid for c in competitors for cid in c["claim_ids"]}
    claims = [c for c in fixture["claims"] if c["id"] in claim_ids]
    source_ids = {sid for c in claims for sid in c["source_ids"]}
    for source in fixture["sources"]:
        if source["id"] in source_ids and not source.get("snapshot_id"):
            upsert_source(conn, source, fixture["id"])
    existing_claims = set(conn.execute(select(t.claims.c.id).where(t.claims.c.id.in_(claim_ids))).scalars())
    for claim in claims:
        if claim["id"] not in existing_claims:
            insert_claim(conn, claim)
    conn.execute(
        t.ventures.update()
        .where(t.ventures.c.id == fixture["id"])
        .values(data={**row["data"], "competitors": competitors}, revision=row["revision"] + 1)
    )
    audit(conn, fixture["id"], "seed", "competitors.refreshed", fixture["id"])


def seed_from_fixture(conn: Connection, seed: dict[str, Any]) -> list[str]:
    for snap in seed["snapshots"]:
        src = next(s for v in seed["ventures"] for s in v["sources"] if s["id"] == snap["source_id"])
        upsert_source(conn, src, None)
        insert_snapshot(conn, snap, [e for e in seed["evidence"] if e["snapshot_id"] == snap["id"]])
    created = []
    for v in seed["ventures"]:
        existing = (
            conn.execute(select(t.ventures).where(t.ventures.c.id == v["id"]).with_for_update()).mappings().first()
        )
        if existing:
            refresh_seed_comparison(conn, existing, v)
            continue
        create_venture(
            conn,
            {"name": v["name"], **{k: v.get(k) for k in VENTURE_DATA_KEYS}},
            venture_id=v["id"],
            label=v["label"],
            actor="seed",
        )
        for s in v["sources"]:
            if s.get("snapshot_id") is None:
                upsert_source(conn, s, v["id"])
        for c in v["claims"]:
            insert_claim(conn, c)
        for s in v["scenarios"]:
            add_scenario(
                conn,
                v["id"],
                s["name"],
                s["inputs"],
                None,
                "seed",
                scenario_id=s["id"],
                label=s["label"],
                note=s.get("note"),
                created_at=s["created_at"],
            )
        for e in v["experiments"]:
            add_experiment(conn, v["id"], e, "seed", validate=False)
        validate_graph(venture_experiments(conn, v["id"]))  # whole fixture graph, once every experiment exists
        for f in v["forecasts"]:
            conn.execute(
                t.forecast_events.insert().values(
                    id=f["event"]["id"],
                    venture_id=v["id"],
                    definition=f["event"],
                    definition_hash=content_hash(event_definition(f["event"])),
                )
            )
            for ver in f["versions"]:
                payload = {k: val for k, val in ver.items() if k != "version_hash"}
                conn.execute(
                    t.forecast_versions.insert().values(
                        version_hash=ver["version_hash"],
                        event_id=f["event"]["id"],
                        version_number=ver["version_number"],
                        payload=payload,
                    )
                )
        for r in v["review_rounds"]:
            insert_review_round(conn, r)
        for run in v.get("research_runs") or []:
            conn.execute(
                t.research_runs.insert().values(
                    id=f"{v['id']}-{run['id']}",
                    venture_id=v["id"],
                    status=run["status"],
                    fingerprint=f"seed:{v['id']}",
                    input={"mode": run["mode"]},
                    steps=run["steps"],
                    result={"note": run["note"]},
                    started_at=run["started_at"],
                    finished_at=run["finished_at"],
                )
            )
        created.append(v["id"])
    return created


# ------------------------------------------------------------------ customer concentration analyses
def load_scenario(conn: Connection, vid: str, sid: str) -> dict[str, Any]:
    row = (
        conn.execute(select(t.scenarios).where(t.scenarios.c.venture_id == vid, t.scenarios.c.id == sid))
        .mappings()
        .first()
    )
    if not row:
        raise NotFound(sid)
    return {"id": row["id"], "name": row["name"], "version": row["version"], "inputs": row["inputs"]}


def _analysis_out(r: Any) -> dict[str, Any]:
    return {
        "id": r["id"],
        "venture_id": r["venture_id"],
        "scenario_id": r["scenario_id"],
        "label": r["label"],
        "created_at": r["created_at"].isoformat(),
        "inputs_hash": r["inputs_hash"],
        "request": r["request"],
        "result": r["result"],
    }


def save_concentration_analysis(
    conn: Connection, vid: str, request: dict[str, Any], result: dict[str, Any], label: str, actor: str = "user"
) -> dict[str, Any]:
    aid = new_id("ca")
    conn.execute(
        t.concentration_analyses.insert().values(
            id=aid,
            venture_id=vid,
            scenario_id=request["scenario_id"],
            label=label,
            inputs_hash=content_hash(request),
            engine_version=result["version"],
            request=request,
            result=result,
        )
    )
    audit(
        conn,
        vid,
        actor,
        "concentration.analysis_saved",
        aid,
        {"scenario_id": request["scenario_id"], "level": result["concentration"]["level"]},
    )
    row = conn.execute(select(t.concentration_analyses).where(t.concentration_analyses.c.id == aid)).mappings().one()
    return _analysis_out(row)


def list_concentration_analyses(conn: Connection, vid: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        select(t.concentration_analyses)
        .where(t.concentration_analyses.c.venture_id == vid)
        .order_by(t.concentration_analyses.c.created_at.desc(), t.concentration_analyses.c.id.desc())
    ).mappings()
    return [_analysis_out(r) for r in rows]
