"""Deterministic readiness rubric, evidence confidence and decision gate (PRD section 8).

No model sets these values. Weights are explainable policy choices, not calibrated probabilities.
"""

from __future__ import annotations

from decimal import ROUND_HALF_EVEN, Decimal
from typing import Any

RUBRIC_VERSION = "readiness-1.0.0"
CONFIDENCE_VERSION = "confidence-1.0.0"
DECISION_VERSION = "gate-1.0.0"
DIMENSIONS = (
    ("problem_evidence", "Problem evidence", 20),
    ("demand_affordability", "Customer demand / affordability evidence", 20),
    ("market_quality", "Addressable market quality", 15),
    ("differentiation", "Competitive differentiation", 10),
    ("unit_economics", "Unit economics / financial feasibility", 20),
    ("execution", "Execution capability", 10),
    ("regulatory", "Regulatory / operating feasibility", 5),
)
DEFAULT_COVERAGE_THRESHOLD = Decimal("0.60")
SUPPORTING_STATES = ("VERIFIED", "ESTIMATED")
DECISIONS = ("BUILD", "EXPERIMENT", "PIVOT", "STOP", "INSUFFICIENT_EVIDENCE")
CONFIDENCE_FACTORS = (
    ("reliability", Decimal("0.25")),
    ("recency", Decimal("0.15")),
    ("geographic_relevance", Decimal("0.15")),
    ("directness", Decimal("0.20")),
    ("contradiction_handling", Decimal("0.10")),
    ("coverage", Decimal("0.15")),
)
RELIABILITY = {
    "OFFICIAL_STATISTIC": 1,
    "OBSERVED": 1,
    "DOCUMENTED_FACT": Decimal("0.75"),
    "DERIVED_ESTIMATE": Decimal("0.5"),
}
DIRECTNESS = {
    "OBSERVED": 1,
    "OFFICIAL_STATISTIC": Decimal("0.5"),
    "DOCUMENTED_FACT": Decimal("0.6"),
    "DERIVED_ESTIMATE": Decimal("0.4"),
}


def _q(x: Decimal, p: str = "0.01") -> Decimal:
    return x.quantize(Decimal(p), rounding=ROUND_HALF_EVEN)


def score_readiness(
    answers: dict[str, dict[str, Any]],
    claims: dict[str, dict[str, Any]],
    threshold: Decimal = DEFAULT_COVERAGE_THRESHOLD,
) -> dict[str, Any]:
    dims = []
    covered_weight = 0
    score = Decimal(0)
    for key, label, weight in DIMENSIONS:
        a = answers.get(key) or {}
        level = a.get("level")
        ev = [e for e in a.get("evidence_ids") or [] if e in claims]
        supporting = [e for e in ev if claims[e].get("state") in SUPPORTING_STATES]
        adequate = level is not None and 0 <= int(level) <= 4 and len(supporting) > 0
        contribution = None
        if adequate:
            covered_weight += weight
            contribution = _q(Decimal(weight) * Decimal(int(level)) / Decimal(4))
            score += contribution
        dims.append(
            {
                "key": key,
                "label": label,
                "weight": weight,
                "level": level,
                "evidence_ids": ev,
                "supporting_evidence_ids": supporting,
                "adequate": adequate,
                "points": str(contribution) if contribution is not None else None,
                "limitations": a.get("limitations")
                or ("no verified or estimated supporting evidence" if not adequate else ""),
            }
        )
    coverage = _q(Decimal(covered_weight) / Decimal(100), "0.0001")
    scorable = coverage >= threshold
    return {
        "rubric_version": RUBRIC_VERSION,
        "dimensions": dims,
        "coverage": str(coverage),
        "coverage_threshold": str(threshold),
        "scorable": scorable,
        "score": str(_q(score)) if scorable else None,
        "max_points_covered": covered_weight,
        "display": f"{_q(score)} of {covered_weight} covered points" if scorable else "Not scorable",
    }


def evidence_confidence(claims: list[dict[str, Any]], geographies: list[str], as_of_year: int) -> dict[str, Any]:
    material = [c for c in claims if c.get("material")]
    if not material:
        return {
            "version": CONFIDENCE_VERSION,
            "level": "UNKNOWN",
            "value": None,
            "factors": [],
            "note": "no material claims",
        }
    supported = [c for c in material if c.get("state") in SUPPORTING_STATES]
    if not supported:
        return {
            "version": CONFIDENCE_VERSION,
            "level": "UNKNOWN",
            "value": None,
            "factors": [],
            "note": "no material claim is verified or estimated",
        }
    n = Decimal(len(supported))

    def avg(fn) -> Decimal:
        return sum((Decimal(str(fn(c))) for c in supported), Decimal(0)) / n

    def recency(c: dict) -> Decimal:
        try:
            year = int(str(c.get("period") or "")[:4])
        except ValueError:
            return Decimal("0.3")
        age = max(0, as_of_year - year)
        return max(Decimal(0), Decimal(1) - Decimal(age) * Decimal("0.2"))

    contradicted = [c for c in material if c.get("state") == "CONTRADICTED"]
    values = {
        "reliability": avg(lambda c: RELIABILITY.get(c.get("kind"), Decimal("0.3"))),
        "recency": avg(recency),
        "geographic_relevance": avg(lambda c: 1 if c.get("geography") in geographies else Decimal("0.4")),
        "directness": avg(lambda c: DIRECTNESS.get(c.get("kind"), Decimal("0.3"))),
        "contradiction_handling": Decimal(1) - Decimal(len(contradicted)) / Decimal(len(material)),
        "coverage": Decimal(len(supported)) / Decimal(len(material)),
    }
    total = sum((values[k] * w for k, w in CONFIDENCE_FACTORS), Decimal(0))
    total = _q(total, "0.0001")
    level = "HIGH" if total >= Decimal("0.75") else "MEDIUM" if total >= Decimal("0.5") else "LOW"
    return {
        "version": CONFIDENCE_VERSION,
        "level": level,
        "value": str(total),
        "factors": [{"key": k, "weight": str(w), "value": str(_q(values[k], "0.0001"))} for k, w in CONFIDENCE_FACTORS],
        "note": "illustrative policy weights; not an empirically calibrated probability",
    }


def decide(inputs: dict[str, Any]) -> dict[str, Any]:
    """inputs: claims[], readiness{}, confidence{}, review{}, economics{summary}, experiments[], flags[], stage_threshold"""
    reasons: list[dict[str, Any]] = []
    flags = list(inputs.get("flags") or [])
    claims = inputs.get("claims") or []
    readiness = inputs["readiness"]
    confidence = inputs["confidence"]
    review = inputs.get("review") or {}
    econ = (inputs.get("economics") or {}).get("summary")
    experiments = inputs.get("experiments") or []
    threshold = Decimal(str(inputs.get("stage_threshold", "70")))
    material = [c for c in claims if c.get("material")]
    critical_flags = [f for f in flags if f.get("critical") and not f.get("resolved")]
    for f in critical_flags:
        reasons.append({"code": "CRITICAL_FLAG", "text": f["text"], "refs": f.get("refs", [])})
    hold = False
    decision: str
    legal = [f for f in critical_flags if f.get("category") in ("legal", "safety", "prohibited")]
    viable_test = any(e.get("status") in ("PLANNED", "RUNNING") and e.get("success_gate") for e in experiments)
    gaps = [c for c in material if c.get("state") in ("MISSING", "UNVERIFIED")]
    fatal = [c for c in material if c.get("state") == "CONTRADICTED" and c.get("critical")]
    hypotheses = [c for c in material if c.get("state") == "HYPOTHESIS"]
    unit = Decimal(econ["unit_contribution"]) if econ and econ.get("unit_contribution") is not None else None
    if legal:
        hold = True
        decision = "INSUFFICIENT_EVIDENCE"
        reasons.append(
            {
                "code": "HOLD_LEGAL_SAFETY",
                "text": "Critical legal or safety issue unresolved. This is not legal advice; seek qualified review.",
                "refs": [f.get("id") for f in legal],
            }
        )
    elif not readiness["scorable"] or (gaps and any(c.get("critical") for c in gaps)):
        decision = "EXPERIMENT" if viable_test else "INSUFFICIENT_EVIDENCE"
        reasons.append(
            {
                "code": "MATERIAL_GAPS",
                "text": f"{len(gaps)} material claims are missing or unverified; readiness coverage {readiness['coverage']}.",
                "refs": [c["id"] for c in gaps],
            }
        )
    elif fatal:
        decision = "STOP"
        reasons.append(
            {
                "code": "FATAL_CONTRADICTION",
                "text": "A critical material claim is contradicted by verified evidence.",
                "refs": [c["id"] for c in fatal],
            }
        )
    elif unit is not None and unit <= 0:
        decision = "PIVOT"
        reasons.append(
            {
                "code": "NEGATIVE_UNIT_ECONOMICS",
                "text": "Price does not exceed variable cost per customer under the stated model.",
                "refs": [],
            }
        )
    elif hypotheses:
        decision = "EXPERIMENT"
        reasons.append(
            {
                "code": "OPEN_ASSUMPTIONS",
                "text": f"{len(hypotheses)} material claims are still hypotheses.",
                "refs": [c["id"] for c in hypotheses],
            }
        )
    else:
        blockers = []
        if readiness.get("score") is None or Decimal(readiness["score"]) < threshold:
            blockers.append(f"readiness below stage threshold {threshold}")
        if confidence.get("level") in ("LOW", "UNKNOWN"):
            blockers.append(f"evidence confidence is {confidence.get('level')}")
        if review.get("critical_unresolved"):
            blockers.append("critical reviewer dissent unresolved")
        if review.get("status") not in ("ALIGNED",):
            blockers.append(f"review status is {review.get('status') or 'NOT_RUN'}")
        if not any(e.get("status") == "SUCCEEDED" and e.get("outcome_status") == "CONFIRMED" for e in experiments):
            blockers.append("no experiment with a confirmed successful outcome")
        if critical_flags:
            blockers.append("critical flags unresolved")
        if blockers:
            decision = "EXPERIMENT"
            reasons.append({"code": "BUILD_CRITERIA_UNMET", "text": "; ".join(blockers), "refs": []})
        else:
            decision = "BUILD"
            reasons.append(
                {"code": "BUILD_CRITERIA_MET", "text": "Stage criteria and evidence thresholds satisfied.", "refs": []}
            )
    if decision == "BUILD" and review.get("critical_unresolved"):
        decision = "EXPERIMENT"
    if review.get("critical_unresolved"):
        reasons.append(
            {
                "code": "CRITICAL_DISSENT",
                "text": "Reviewers disagree on a critical claim; an unqualified BUILD is blocked.",
                "refs": [c["claim_id"] for c in review["critical_unresolved"]],
            }
        )
    # Dependency-aware: prefer a planned or running test whose prerequisites already have confirmed evidence.
    confirmed = {
        e["id"] for e in experiments if e.get("status") == "SUCCEEDED" and e.get("outcome_status") == "CONFIRMED"
    }
    candidates = [e for e in experiments if e.get("status") in ("PLANNED", "RUNNING")]

    def waiting(e: dict[str, Any]) -> list[str]:
        return [p for p in e.get("prerequisite_ids") or [] if p not in confirmed]

    next_exp = next((e for e in candidates if not waiting(e)), candidates[0] if candidates else None)
    return {
        "decision_version": DECISION_VERSION,
        "recommendation": decision,
        "hold": hold,
        "reasons": reasons,
        "critical_flags": critical_flags,
        "next_experiment": {"id": next_exp["id"], "title": next_exp["title"], "waiting_on": waiting(next_exp)}
        if next_exp
        else None,
        "model_prose_used": False,
        "success_probability": None,
    }
