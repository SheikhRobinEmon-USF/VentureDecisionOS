"""Cross-venture research budget planner (Week 3). Mirrored in packages/domain/src/research-budget.ts.

Given candidate validation tests across up to five ventures, a cost limit and an effort limit in ONE
currency, choose the set of tests with the highest total user-supplied information-value score that fits
both limits. The search is exhaustive over at most 15 eligible tests, so the answer is provably the best
feasible set under the stated scoring; it is not an optimiser heuristic and not a calibrated return.

Rules:
* Money and hours are decimals with at most 2 places; they are converted to integer hundredths so the
  Python and TypeScript engines agree exactly. No FX conversion: every cost is in the budget currency.
* At most one selected test per assumption (venture + claim), so an assumption is never counted twice.
* Only uncertain key assumptions are eligible: claims that are not VERIFIED or ESTIMATED, or whose
  supporting evidence has expired under the evidence-freshness policy.
* Tie-breaks, in order: higher total score, lower total cost, lower total effort, more ventures covered,
  then the alphabetically smallest list of test IDs.
"""

from __future__ import annotations

import re
from typing import Any

PLANNER_VERSION = "research-budget-1.0.0"
MAX_VENTURES = 5
MAX_ELIGIBLE = 15
MAX_CANDIDATES = 40
CURRENCIES = ("USD", "BDT")
SUPPORTED_STATES = ("VERIFIED", "ESTIMATED")
_AMOUNT = re.compile(r"^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$")


class BudgetError(ValueError):
    """Invalid planner request (shown to the user; nothing is computed)."""


def _hundredths(raw: Any) -> int | None:
    """'12.5' -> 1250. Rejects floats, signs, exponents and more than two decimals."""
    if not isinstance(raw, str) or not _AMOUNT.match(raw.strip()):
        return None
    whole, _, frac = raw.strip().partition(".")
    return int(whole) * 100 + int((frac + "00")[:2])


def _fmt(units: int) -> str:
    return f"{units // 100}.{units % 100:02d}"


def _ratio(part: int, whole: int) -> str:
    q = part * 10000 // whole  # truncated to 4 decimals with integer arithmetic (matches the TS twin)
    return f"{q // 10000}.{q % 10000:04d}"


def _key(c: dict[str, Any]) -> str:
    return f"{c['venture_id']}::{c['claim_id']}"


def validate_request(request: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    budget = request.get("budget") or {}
    if budget.get("currency") not in CURRENCIES:
        raise BudgetError(f"budget currency must be one of {list(CURRENCIES)}; costs are not converted")
    cost_limit = _hundredths(budget.get("cost_limit"))
    effort_limit = _hundredths(budget.get("effort_hours_limit"))
    if cost_limit is None:
        raise BudgetError("cost limit must be a non-negative amount with at most 2 decimals")
    if effort_limit is None:
        raise BudgetError("effort limit must be a non-negative number of hours with at most 2 decimals")
    candidates = request.get("candidates")
    if not isinstance(candidates, list):
        raise BudgetError("candidates must be a list")
    if len(candidates) > MAX_CANDIDATES:
        raise BudgetError(f"at most {MAX_CANDIDATES} candidate tests per plan")
    ids = [c.get("id") for c in candidates]
    if any(not isinstance(i, str) or not i.strip() for i in ids):
        raise BudgetError("every candidate test needs an id")
    if len(set(ids)) != len(ids):
        raise BudgetError("candidate test ids must be unique")
    scope = request.get("venture_ids")
    if not isinstance(scope, list) or not scope or any(not isinstance(v, str) for v in scope):
        raise BudgetError("select at least one venture")
    if len(set(scope)) != len(scope):
        raise BudgetError("venture ids must be unique")
    if len(scope) > MAX_VENTURES:
        raise BudgetError(f"select at most {MAX_VENTURES} ventures")
    return {
        "currency": budget["currency"],
        "cost": cost_limit,
        "effort": effort_limit,
        "scope": sorted(scope),
    }, candidates


def _classify(c: dict[str, Any], context: dict[str, Any], limits: dict[str, Any]) -> dict[str, Any]:
    in_scope = c.get("venture_id") in limits["scope"]
    venture = context.get(c.get("venture_id") or "") if in_scope else None
    reasons: list[str] = []
    cost = _hundredths(c.get("cost"))
    effort = _hundredths(c.get("effort_hours"))
    score = _hundredths(c.get("value_score"))
    if cost is None:
        reasons.append("cost must be a non-negative amount with at most 2 decimals")
    if effort is None:
        reasons.append("effort must be a non-negative number of hours with at most 2 decimals")
    if score is None or score > 10000:
        reasons.append("value score must be between 0 and 100 with at most 2 decimals")
    claim = None
    if not in_scope:
        reasons.append("venture is not one of the ventures selected for this plan")
    elif venture is None:
        reasons.append("venture not found")
    else:
        claim = next((x for x in venture["claims"] if x["id"] == c.get("claim_id")), None)
        if claim is None:
            reasons.append("assumption (claim) not found in this venture")
    base = {
        "id": c["id"],
        "venture_id": c.get("venture_id"),
        "venture_name": venture["name"] if venture else None,
        "claim_id": c.get("claim_id"),
        "claim_text": claim["text"] if claim else None,
        "claim_state": claim["state"] if claim else None,
        "critical": bool(claim and claim.get("critical")),
        "evidence_ids": sorted(claim.get("evidence_ids") or []) if claim else [],
        "experiment_id": c.get("experiment_id") or None,
        "title": (c.get("title") or "").strip() or "Untitled test",
        "cost": _fmt(cost) if cost is not None else None,
        "effort_hours": _fmt(effort) if effort is not None else None,
        "value_score": _fmt(score) if score is not None else None,
    }
    if reasons:
        return {**base, "code": "INVALID", "reasons": reasons}
    assert claim is not None and venture is not None
    expired = claim["id"] in (venture.get("expired_claim_ids") or [])
    if claim["state"] in SUPPORTED_STATES and not expired:
        return {
            **base,
            "code": "ASSUMPTION_SUPPORTED",
            "reasons": [f"claim is {claim['state']} with current evidence; no validation test is needed"],
        }
    if cost > limits["cost"] or effort > limits["effort"]:
        over = []
        if cost > limits["cost"]:
            over.append(f"cost {_fmt(cost)} exceeds the {_fmt(limits['cost'])} limit on its own")
        if effort > limits["effort"]:
            over.append(f"effort {_fmt(effort)} h exceeds the {_fmt(limits['effort'])} h limit on its own")
        return {**base, "code": "EXCEEDS_LIMIT_ALONE", "reasons": over, "_units": (cost, effort, score)}
    return {
        **base,
        "code": "ELIGIBLE",
        "reasons": ["revalidation: supporting evidence has expired"] if expired else [],
        "_units": (cost, effort, score),
    }


def _better(a: tuple, b: tuple | None) -> bool:
    """a, b = (score, cost, effort, venture_count, ids). Higher score, lower cost, lower effort, more ventures, smaller ids."""
    if b is None:
        return True
    if a[0] != b[0]:
        return a[0] > b[0]
    if a[1] != b[1]:
        return a[1] < b[1]
    if a[2] != b[2]:
        return a[2] < b[2]
    if a[3] != b[3]:
        return a[3] > b[3]
    return a[4] < b[4]


def plan_research_budget(request: dict[str, Any], context: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """context: {venture_id: {name, claims:[{id,text,state,critical,material,evidence_ids}], expired_claim_ids, latest_decision_id}}"""
    limits, candidates = validate_request(request)
    missing = [v for v in limits["scope"] if v not in context]
    if missing:
        raise BudgetError(f"unknown venture: {', '.join(missing)}")
    rows = [_classify(c, context, limits) for c in sorted(candidates, key=lambda c: c["id"])]
    eligible = [r for r in rows if r["code"] == "ELIGIBLE"]
    if len(eligible) > MAX_ELIGIBLE:
        raise BudgetError(f"at most {MAX_ELIGIBLE} eligible tests can be compared exhaustively; remove some candidates")
    n = len(eligible)
    keys = [_key(r) for r in eligible]
    best: tuple | None = None
    best_mask = 0
    evaluated = 0
    for mask in range(1 << n):
        cost = effort = score = 0
        seen: set[str] = set()
        ventures: set[str] = set()
        ok = True
        for i in range(n):
            if mask >> i & 1:
                if keys[i] in seen:
                    ok = False
                    break
                seen.add(keys[i])
                c, e, s = eligible[i]["_units"]
                cost += c
                effort += e
                score += s
                ventures.add(eligible[i]["venture_id"])
        if not ok or cost > limits["cost"] or effort > limits["effort"]:
            continue
        evaluated += 1
        ids = tuple(eligible[i]["id"] for i in range(n) if mask >> i & 1)
        cand = (score, cost, effort, len(ventures), ids)
        if _better(cand, best):
            best, best_mask = cand, mask
    assert best is not None  # the empty set is always feasible
    chosen = {eligible[i]["id"] for i in range(n) if best_mask >> i & 1}
    chosen_keys = {_key(r) for r in eligible if r["id"] in chosen}
    used_cost, used_effort = best[1], best[2]
    selected, excluded = [], []
    for r in rows:
        units = r.pop("_units", None)
        if r["id"] in chosen:
            selected.append({**r, "code": "SELECTED"})
            continue
        if r["code"] == "ELIGIBLE":
            assert units is not None
            if _key(r) in chosen_keys:
                other = next(x["id"] for x in eligible if x["id"] in chosen and _key(x) == _key(r))
                r = {
                    **r,
                    "code": "DUPLICATE_ASSUMPTION",
                    "reasons": [f"assumption already covered by selected test {other}"],
                }
            else:
                need_cost = max(0, used_cost + units[0] - limits["cost"])
                need_effort = max(0, used_effort + units[1] - limits["effort"])
                gap = []
                if need_cost:
                    gap.append(f"{_fmt(need_cost)} {limits['currency']} more budget")
                if need_effort:
                    gap.append(f"{_fmt(need_effort)} more hours")
                text = (
                    "adding it to the selection would need " + " and ".join(gap)
                    if gap
                    else "a higher-scoring combination uses the same resources"
                )
                r = {**r, "code": "NOT_IN_BEST_COMBINATION", "reasons": [text]}
        excluded.append(r)
    ventures_in_scope = limits["scope"]
    key_assumptions = []
    for vid in ventures_in_scope:
        v = context[vid]
        expired = set(v.get("expired_claim_ids") or [])
        for cl in v["claims"]:
            uncertain = cl["state"] not in SUPPORTED_STATES or cl["id"] in expired
            if cl.get("material") and cl.get("critical") and uncertain:
                key_assumptions.append(
                    {
                        "venture_id": vid,
                        "venture_name": v["name"],
                        "claim_id": cl["id"],
                        "text": cl["text"],
                        "covered_by": None,
                    }
                )
    by_key = {f"{x['venture_id']}::{x['claim_id']}": x for x in key_assumptions}
    for s in selected:
        if _key(s) in by_key:
            by_key[_key(s)]["covered_by"] = s["id"]
    covered = sum(1 for x in key_assumptions if x["covered_by"])
    per_venture = []
    for vid in ventures_in_scope:
        mine = [s for s in selected if s["venture_id"] == vid]
        per_venture.append(
            {
                "venture_id": vid,
                "venture_name": context[vid]["name"],
                "selected": len(mine),
                "cost": _fmt(sum(_hundredths(s["cost"]) or 0 for s in mine)),
                "effort_hours": _fmt(sum(_hundredths(s["effort_hours"]) or 0 for s in mine)),
                "value_score": _fmt(sum(_hundredths(s["value_score"]) or 0 for s in mine)),
                "latest_decision_id": context[vid].get("latest_decision_id"),
            }
        )
    return {
        "planner_version": PLANNER_VERSION,
        "method": "exhaustive",
        "currency": limits["currency"],
        "venture_ids": limits["scope"],
        "limits": {"cost": _fmt(limits["cost"]), "effort_hours": _fmt(limits["effort"])},
        "totals": {
            "cost": _fmt(used_cost),
            "effort_hours": _fmt(used_effort),
            "value_score": _fmt(best[0]),
            "ventures_covered": best[3],
        },
        "remaining": {"cost": _fmt(limits["cost"] - used_cost), "effort_hours": _fmt(limits["effort"] - used_effort)},
        "selected": selected,
        "excluded": excluded,
        "coverage": {
            "key_assumptions": len(key_assumptions),
            "covered": covered,
            "ratio": None if not key_assumptions else _ratio(covered, len(key_assumptions)),
            "items": key_assumptions,
        },
        "per_venture": per_venture,
        "combinations": {"eligible_tests": n, "feasible_evaluated": evaluated, "searched": 1 << n},
        "tie_break": [
            "higher total score",
            "lower total cost",
            "lower total effort",
            "more ventures covered",
            "alphabetical test ids",
        ],
        "note": "Value scores are user-supplied relative priorities, not calibrated returns or success probabilities.",
    }


def build_context(
    ventures: list[dict[str, Any]], evaluations: dict[str, dict[str, Any]], latest_decisions: dict[str, str | None]
) -> dict[str, dict[str, Any]]:
    """Reduce full venture records to what the planner needs (shared by API and tests)."""
    out: dict[str, dict[str, Any]] = {}
    for v in ventures:
        fresh = (evaluations.get(v["id"]) or {}).get("evidence_freshness") or {}
        expired = sorted(
            {
                cid
                for row in fresh.get("rows") or []
                if row.get("status") == "EXPIRED"
                for cid in row.get("claim_ids") or []
            }
        )
        out[v["id"]] = {
            "name": v["name"],
            "claims": [
                {
                    "id": c["id"],
                    "text": c["text"],
                    "state": c["state"],
                    "critical": bool(c.get("critical")),
                    "material": bool(c.get("material")),
                    "evidence_ids": c.get("evidence_ids") or [],
                }
                for c in v["claims"]
            ],
            "expired_claim_ids": expired,
            "latest_decision_id": latest_decisions.get(v["id"]),
        }
    return out
