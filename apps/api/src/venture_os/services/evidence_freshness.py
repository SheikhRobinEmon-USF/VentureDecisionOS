"""Deterministic evidence review deadlines, mirrored in evidence-freshness.ts."""

from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Any

FRESHNESS_POLICY = "evidence-freshness-1.0.0"
WARNING_DAYS = 30
PRIORITY = {"EXPIRED": 0, "DUE_SOON": 1, "UNKNOWN": 2, "CURRENT": 3}


def _capture_day(raw: str | None) -> date | None:
    prefix = (raw or "")[:10]
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", prefix):
        return None
    try:
        return date.fromisoformat(prefix)
    except ValueError:
        return None


def freshness_decision_status(rows: list[dict[str, Any]], as_of: str) -> str:
    relevant = [r for r in rows if r["supports_decision"]]
    if any(r["expires_on"] and r["expires_on"] <= as_of for r in relevant):
        return "REVALIDATION_REQUIRED"
    if relevant and all(r["expires_on"] and r["captured_on"] and r["captured_on"] <= as_of for r in relevant):
        return "CURRENT"
    return "UNKNOWN"


def evidence_freshness(
    venture: dict[str, Any], as_of: date, evidence: list[dict[str, Any]] | None = None
) -> dict[str, Any]:
    sources = {s["id"]: s for s in venture.get("sources") or []}
    records = {e["id"]: e for e in evidence or []}
    rubric = {id_ for item in (venture.get("rubric_answers") or {}).values() for id_ in item.get("evidence_ids") or []}
    scenarios = venture.get("scenarios") or []
    base = next((s for s in scenarios if s["name"] == "Base"), scenarios[0] if scenarios else {})
    assumptions = [
        {"claim_id": i["claim_id"], "label": i["label"], "scenario_id": None}
        for i in (venture.get("market_model") or {}).get("inputs") or []
        if i.get("claim_id")
    ]
    links = {
        s["id"]: s["inputs"]["assumption_claim_ids"]
        for s in scenarios
        if isinstance(s["inputs"].get("assumption_claim_ids"), dict)
    }
    assumptions += [
        {"claim_id": id_, "label": field, "scenario_id": s["id"]}
        for s in scenarios
        for field, id_ in sorted(links.get(s["id"], {}).items())
        if isinstance(id_, str) and id_
    ]
    groups: dict[str, tuple[str | None, list[dict[str, Any]]]] = {}
    for claim in venture["claims"]:
        ids = dict.fromkeys(claim.get("evidence_ids") or [])
        if not ids and (claim.get("source_ids") or claim.get("snapshot_id")):
            groups[f"claim:{claim['id']}"] = (None, [claim])
        for id_ in ids:
            groups.setdefault(f"evidence:{id_}", (id_, []))[1].append(claim)

    ranked = []
    for key, (id_, claims) in groups.items():
        item = records.get(id_, {})
        snapshot_id = item.get("snapshot_id") if id_ else claims[0].get("snapshot_id")
        source_ids = [item["source_id"]] if item else [sid for c in claims for sid in c.get("source_ids") or []]
        linked = [sources.get(sid, {}) for sid in source_ids]
        kinds = {s.get("kind") for s in linked}
        max_age = 180
        if "OFFICIAL_VENDOR_PAGE" in kinds:
            max_age = 90
        elif "OFFICIAL_API" in kinds or any(c.get("kind") == "OFFICIAL_STATISTIC" for c in claims):
            max_age = 365
        captured = None
        if snapshot_id:
            source_date = next(
                (s["retrieved_at"] for s in linked if s.get("snapshot_id") == snapshot_id and s.get("retrieved_at")),
                None,
            )
            claim_date = next(
                (c["retrieved_at"] for c in claims if c.get("snapshot_id") == snapshot_id and c.get("retrieved_at")),
                None,
            )
            stamp = next((x for x in (item.get("retrieved_at"), claim_date, source_date) if x is not None), None)
            captured = _capture_day(stamp)
        delay = timedelta(days=max_age)
        expires = captured + delay if captured and captured <= min(as_of, date.max - delay) else None
        remaining = (expires - as_of).days if expires else None
        status = "UNKNOWN"
        if remaining is not None:
            status = "EXPIRED" if remaining <= 0 else "DUE_SOON" if remaining <= WARNING_DAYS else "CURRENT"
        claim_ids = sorted(c["id"] for c in claims)
        affected = [a for a in assumptions if a["claim_id"] in claim_ids]
        critical = any(c.get("critical") for c in claims)
        supports = (
            critical
            or any(c.get("material") or c["id"] in rubric for c in claims)
            or id_ in rubric
            or any(a["scenario_id"] is None or a["scenario_id"] == base.get("id") for a in affected)
        )
        row = {
            "evidence_id": id_,
            "snapshot_id": snapshot_id,
            "claim_ids": claim_ids,
            "assumptions": affected,
            "supports_decision": supports,
            "status": status,
            "captured_on": captured.isoformat() if captured else None,
            "expires_on": expires.isoformat() if expires else None,
            "max_age_days": max_age,
            "days_remaining": remaining,
        }
        ranked.append(((PRIORITY[status], 0 if critical else 1 if supports else 2, remaining or 0, key), row))
    ranked.sort(key=lambda pair: pair[0])
    rows = [row for _, row in ranked]
    day = as_of.isoformat()
    return {
        "policy": FRESHNESS_POLICY,
        "as_of": day,
        "warning_days": WARNING_DAYS,
        "decision_status": freshness_decision_status(rows, day),
        "rows": rows,
    }


def decision_freshness_history(records: list[dict[str, Any]], as_of: str) -> dict[str, Any]:
    decisions = []
    for item in records:
        report = item.get("report")
        if report is None:
            continue
        impacted = [
            claim
            for row in report["rows"]
            if row["supports_decision"] and row["expires_on"] and row["expires_on"] <= as_of
            for claim in row["claim_ids"]
        ]
        decisions.append(
            {
                "id": item["id"],
                "recommendation": item["recommendation"],
                "status": freshness_decision_status(report["rows"], as_of),
                "expired_claim_ids": sorted(set(impacted)),
            }
        )
    return {
        "current": sum(item["status"] == "CURRENT" for item in decisions),
        "tracked": len(decisions),
        "legacy": len(records) - len(decisions),
        "decisions": decisions,
    }
