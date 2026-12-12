"""Compose the deterministic engines over one venture record (API, export and golden fixtures)."""

from __future__ import annotations

from datetime import date
from typing import Any

from .decision import decide, evidence_confidence, score_readiness
from .economics import ScenarioError, run_scenario
from .evidence_freshness import evidence_freshness
from .review import audit_reviewer_output, compute_agreement


def evaluate_round(round_: dict[str, Any]) -> dict[str, Any]:
    bundle = round_["bundle"]
    reviewers = []
    audits = {}
    for r in round_["reviewers"]:
        audit = (
            audit_reviewer_output(r.get("raw_output") or {}, bundle)
            if r.get("available")
            else {"accepted": [], "rejected": []}
        )
        audits[r["role"]] = audit
        reviewers.append({**r, "verdicts": audit["accepted"]})
    metrics = compute_agreement(bundle, reviewers, round_["round"])
    return {"round_id": round_["id"], "metrics": metrics, "audits": audits}


def base_scenario(venture: dict[str, Any]) -> dict[str, Any] | None:
    scenarios = venture.get("scenarios") or []
    return next((s for s in scenarios if s["name"] == "Base"), scenarios[0] if scenarios else None)


def evaluate_venture(
    venture: dict[str, Any],
    as_of_year: int = 2026,
    as_of_day: date | None = None,
    evidence: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    claims = venture["claims"]
    by_id = {c["id"]: c for c in claims}
    rounds = [evaluate_round(r) for r in venture.get("review_rounds") or []]
    latest = rounds[-1]["metrics"] if rounds else None
    readiness = score_readiness(venture.get("rubric_answers") or {}, by_id)
    confidence = evidence_confidence(claims, venture.get("countries") or [], as_of_year)
    base = base_scenario(venture)
    economics = None
    economics_error = None
    if base:
        try:
            economics = run_scenario(base["inputs"], sensitivity=False)
        except ScenarioError as exc:
            economics_error = str(exc)
    experiments = []
    for e in venture.get("experiments") or []:
        experiments.append(e)
    decision = decide(
        {
            "claims": claims,
            "readiness": readiness,
            "confidence": confidence,
            "review": latest,
            "economics": economics,
            "experiments": experiments,
            "flags": venture.get("flags") or [],
            "stage_threshold": venture.get("stage_threshold", "70"),
        }
    )
    return {
        "venture_id": venture["id"],
        "evidence_freshness": evidence_freshness(venture, as_of_day or date(as_of_year, 11, 30), evidence),
        "readiness": readiness,
        "confidence": confidence,
        "review_rounds": rounds,
        "base_scenario_id": base["id"] if base else None,
        "economics_summary": economics["summary"] if economics else None,
        "economics_error": economics_error,
        "decision": decision,
    }
