"""Review audit and agreement metrics (PRD section 8, guide section 8).

Reviewer outputs are untrusted. Code checks every evidence and claim ID against the frozen bundle,
rejects invented citations, and computes agreement only on comparable, supported material claims.
"""

from __future__ import annotations

from decimal import ROUND_HALF_EVEN, Decimal
from typing import Any

VERDICTS = ("SUPPORTED", "NOT_SUPPORTED", "CONTESTED", "UNCLEAR")
AGREEMENT_TARGET = Decimal("0.90")
MIN_COVERAGE = Decimal("0.80")
MAX_ROUNDS = 2
ROLES = ("market", "finance", "skeptic")


def audit_reviewer_output(output: dict[str, Any], bundle: dict[str, Any]) -> dict[str, Any]:
    claim_ids = {c["id"] for c in bundle["claims"]}
    evidence_ids = {e["id"] for e in bundle["evidence"]}
    evidence_for_claim = {c["id"]: set(c.get("evidence_ids") or []) for c in bundle["claims"]}
    accepted, rejected = [], []
    for v in output.get("verdicts", []):
        cid = v.get("claim_id")
        cited = list(v.get("evidence_ids") or [])
        problems = []
        if cid not in claim_ids:
            problems.append("unknown claim id")
        if v.get("verdict") not in VERDICTS:
            problems.append("invalid verdict value")
        unknown = [e for e in cited if e not in evidence_ids]
        if unknown:
            problems.append(f"cites evidence not in frozen bundle: {', '.join(unknown)}")
        if v.get("verdict") == "SUPPORTED" and cid in evidence_for_claim:
            linked = [e for e in cited if e in evidence_for_claim[cid]]
            if not linked:
                problems.append("SUPPORTED verdict cites no evidence linked to this claim")
        if problems:
            rejected.append({**v, "problems": problems})
        else:
            accepted.append(v)
    return {"accepted": accepted, "rejected": rejected}


def _ratio(a: Decimal, b: Decimal) -> Decimal | None:
    if b == 0:
        return None
    return (a / b).quantize(Decimal("0.0001"), rounding=ROUND_HALF_EVEN)


def compute_agreement(bundle: dict[str, Any], reviewers: list[dict[str, Any]], round_number: int = 1) -> dict:
    """reviewers: [{role, family, model_id, available, verdicts(accepted)}]."""
    material = {c["id"]: c for c in bundle["claims"] if c.get("material")}
    total_weight = sum((Decimal(str(c.get("weight", 1))) for c in material.values()), Decimal(0))
    available = [r for r in reviewers if r.get("available")]
    independent: list[dict[str, Any]] = []
    seen_families: set[str] = set()
    for r in available:
        if r["role"] == "skeptic":
            continue
        if r["family"] not in seen_families:
            independent.append(r)
            seen_families.add(r["family"])
    families = sorted({r["family"] for r in available})
    shared_family_notes = []
    skeptic = next((r for r in available if r["role"] == "skeptic"), None)
    if skeptic and skeptic["family"] in seen_families:
        shared_family_notes.append("skeptic shares a model family with a primary reviewer; not counted as a vote")
    a, b = (independent + [None, None])[:2]
    per_claim = []
    reviewed_w = Decimal(0)
    agreed_w = Decimal(0)
    critical = []
    for cid, claim in material.items():
        w = Decimal(str(claim.get("weight", 1)))
        va = next((v for v in (a or {}).get("verdicts", []) if v["claim_id"] == cid), None) if a else None
        vb = next((v for v in (b or {}).get("verdicts", []) if v["claim_id"] == cid), None) if b else None
        vs = next((v for v in (skeptic or {}).get("verdicts", []) if v["claim_id"] == cid), None)
        supported_claim = claim.get("state") in ("VERIFIED", "ESTIMATED")
        comparable = bool(va and vb and supported_claim)
        agreed = comparable and va["verdict"] == vb["verdict"]
        if comparable:
            reviewed_w += w
            if agreed:
                agreed_w += w
        dissent = bool(
            (comparable and not agreed)
            or (vs and vs["verdict"] in ("NOT_SUPPORTED", "CONTESTED") and supported_claim)
        )
        is_critical = bool(claim.get("critical")) and dissent
        if is_critical:
            critical.append(
                {
                    "claim_id": cid,
                    "text": claim.get("text"),
                    "verdicts": {
                        k: (v or {}).get("verdict") for k, v in (("a", va), ("b", vb), ("skeptic", vs))
                    },
                }
            )
        if not supported_claim:
            status = "UNSUPPORTED"
        elif not (va or vb):
            status = "UNREVIEWED"
        elif not comparable:
            status = "SINGLE_REVIEW"
        elif agreed and not dissent:
            status = "AGREED"
        else:
            status = "DISAGREED"
        if is_critical:
            status = "CRITICAL_CONTESTED"
        per_claim.append(
            {
                "claim_id": cid,
                "weight": str(w),
                "status": status,
                "a": (va or {}).get("verdict"),
                "b": (vb or {}).get("verdict"),
                "skeptic": (vs or {}).get("verdict"),
            }
        )
    agreement = _ratio(agreed_w, reviewed_w)
    coverage = _ratio(reviewed_w, total_weight)
    if len(independent) < 2:
        status = "LIMITED_INDEPENDENCE"
    elif coverage is None or coverage < MIN_COVERAGE:
        status = "INSUFFICIENT_COVERAGE"
    elif critical:
        status = "CONTESTED" if round_number >= MAX_ROUNDS else "CHALLENGE_NEEDED"
    elif agreement is not None and agreement >= AGREEMENT_TARGET:
        status = "ALIGNED"
    else:
        status = "CONTESTED" if round_number >= MAX_ROUNDS else "CHALLENGE_NEEDED"
    return {
        "round": round_number,
        "status": status,
        "agreement_ratio": str(agreement) if agreement is not None else None,
        "coverage_ratio": str(coverage) if coverage is not None else None,
        "agreement_target": str(AGREEMENT_TARGET),
        "target_note": "internal quality signal; not forced, not correctness, not success odds",
        "independent_families": [r["family"] for r in independent],
        "available_families": families,
        "unavailable_reviewers": [
            {"role": r["role"], "reason": r.get("unavailable_reason")} for r in reviewers if not r.get("available")
        ],
        "cross_family_reviewed": len(independent) >= 2,
        "notes": shared_family_notes,
        "critical_unresolved": critical,
        "claims": per_claim,
    }
