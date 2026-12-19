"""Cross-venture research budget planner: hand-checked fixtures, an independent brute-force oracle and properties."""

import itertools
import json
import random
from decimal import Decimal
from pathlib import Path

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from venture_os.services.research_budget import BudgetError, plan_research_budget

FIX = json.loads((Path(__file__).resolve().parents[3] / "tests/fixtures/research_budget_fixtures.json").read_text())
CTX = FIX["context"]


@pytest.mark.parametrize("case", FIX["cases"], ids=[c["name"] for c in FIX["cases"]])
def test_hand_checked_fixture(case):
    r = plan_research_budget(case["request"], CTX)
    exp = case["expected"]
    assert sorted(s["id"] for s in r["selected"]) == exp["selected"]
    assert r["totals"] == exp["totals"]
    if "remaining" in exp:
        assert r["remaining"] == exp["remaining"]
    codes = {x["id"]: x["code"] for x in r["excluded"]}
    assert codes == exp["codes"]
    for tid, reasons in (exp.get("reasons") or {}).items():
        assert next(x for x in r["excluded"] if x["id"] == tid)["reasons"] == reasons
    if "coverage" in exp:
        assert {k: r["coverage"][k] for k in ("key_assumptions", "covered", "ratio")} == exp["coverage"]
    limits = case["request"]["budget"]
    assert Decimal(r["totals"]["cost"]) <= Decimal(limits["cost_limit"])
    assert Decimal(r["totals"]["effort_hours"]) <= Decimal(limits["effort_hours_limit"])


@pytest.mark.parametrize("case", FIX["errors"], ids=[c["name"] for c in FIX["errors"]])
def test_invalid_requests_compute_nothing(case):
    with pytest.raises(BudgetError, match=case["error"]):
        plan_research_budget(case["request"], CTX)


def oracle(request, context):
    """Independent reference: enumerate every combination of eligible tests with itertools and Decimal."""
    lim_c = Decimal(request["budget"]["cost_limit"])
    lim_e = Decimal(request["budget"]["effort_hours_limit"])
    scope = set(request["venture_ids"])
    eligible = []
    for c in request["candidates"]:
        v = context.get(c["venture_id"]) if c["venture_id"] in scope else None
        claim = next((x for x in v["claims"] if x["id"] == c["claim_id"]), None) if v else None
        if not claim:
            continue
        if claim["state"] in ("VERIFIED", "ESTIMATED") and claim["id"] not in v["expired_claim_ids"]:
            continue
        cost, eff, val = Decimal(c["cost"]), Decimal(c["effort_hours"]), Decimal(c["value_score"])
        if any(-x.as_tuple().exponent > 2 for x in (cost, eff, val)) or val > 100:
            continue  # invalid input: more than 2 decimals or a score above 100
        if cost <= lim_c and eff <= lim_e:
            eligible.append((c["id"], f"{c['venture_id']}::{c['claim_id']}", c["venture_id"], cost, eff, val))
    best = None
    for k in range(len(eligible) + 1):
        for combo in itertools.combinations(eligible, k):
            if len({x[1] for x in combo}) != len(combo):
                continue
            cost = sum((x[3] for x in combo), Decimal(0))
            eff = sum((x[4] for x in combo), Decimal(0))
            if cost > lim_c or eff > lim_e:
                continue
            val = sum((x[5] for x in combo), Decimal(0))
            rank = (-val, cost, eff, -len({x[2] for x in combo}), tuple(sorted(x[0] for x in combo)))
            if best is None or rank < best[0]:
                best = (rank, combo)
    return sorted(x[0] for x in best[1]), -best[0][0]


@pytest.mark.parametrize("case", FIX["cases"], ids=[c["name"] for c in FIX["cases"]])
def test_fixture_matches_brute_force_oracle(case):
    r = plan_research_budget(case["request"], CTX)
    ids, value = oracle(case["request"], CTX)
    assert sorted(s["id"] for s in r["selected"]) == ids
    assert Decimal(r["totals"]["value_score"]) == value


amount = st.integers(0, 50000).map(lambda n: f"{n // 100}.{n % 100:02d}")
claims = [
    ("va", "a1"),
    ("va", "a2"),
    ("va", "a3"),
    ("va", "a4"),
    ("vb", "b1"),
    ("vb", "b2"),
    ("vb", "b3"),
    ("vc", "c1"),
]


@settings(max_examples=120, deadline=None)
@given(
    data=st.lists(st.tuples(st.sampled_from(claims), amount, amount, st.integers(0, 10000)), min_size=0, max_size=9),
    cost_limit=amount,
    effort_limit=amount,
    seed=st.integers(0, 1000),
)
def test_properties_limits_optimality_and_order_independence(data, cost_limit, effort_limit, seed):
    cands = [
        {
            "id": f"x{i:02d}",
            "venture_id": v,
            "claim_id": c,
            "title": "t",
            "cost": cost,
            "effort_hours": eff,
            "value_score": f"{s // 100}.{s % 100:02d}",
        }
        for i, ((v, c), cost, eff, s) in enumerate(data)
    ]
    request = {
        "budget": {"currency": "USD", "cost_limit": cost_limit, "effort_hours_limit": effort_limit},
        "venture_ids": ["va", "vb", "vc"],
        "candidates": cands,
    }
    r = plan_research_budget(request, CTX)
    assert Decimal(r["totals"]["cost"]) <= Decimal(cost_limit)
    assert Decimal(r["totals"]["effort_hours"]) <= Decimal(effort_limit)
    keys = [f"{s['venture_id']}::{s['claim_id']}" for s in r["selected"]]
    assert len(keys) == len(set(keys)), "an assumption was counted twice"
    ids, value = oracle(request, CTX)
    assert sorted(s["id"] for s in r["selected"]) == ids
    assert Decimal(r["totals"]["value_score"]) == value
    shuffled = list(cands)
    random.Random(seed).shuffle(shuffled)
    assert plan_research_budget({**request, "candidates": shuffled}, CTX) == r
    assert len(r["selected"]) + len(r["excluded"]) == len(cands)


def test_raising_the_budget_never_lowers_the_best_score():
    case = next(c for c in FIX["cases"] if c["name"] == "cost limit binds")
    low = plan_research_budget(case["request"], CTX)
    high = plan_research_budget({**case["request"], "budget": {**case["request"]["budget"], "cost_limit": "1500"}}, CTX)
    assert Decimal(high["totals"]["value_score"]) >= Decimal(low["totals"]["value_score"])
    assert sorted(s["id"] for s in high["selected"]) == ["t1", "t2", "t3"]


def test_selected_tests_carry_assumption_evidence_and_decision_ids():
    case = next(c for c in FIX["cases"] if c["name"] == "supported claim excluded, expired evidence revalidated")
    r = plan_research_budget(case["request"], CTX)
    t2 = next(s for s in r["selected"] if s["id"] == "t2")
    assert t2["claim_id"] == "b2" and t2["evidence_ids"] == ["ev-b2"]
    assert t2["reasons"] == ["revalidation: supporting evidence has expired"]
    assert {p["venture_id"]: p["latest_decision_id"] for p in r["per_venture"]} == {"va": "d-a-1", "vb": None}
    assert "not calibrated returns" in r["note"]


def test_too_many_eligible_tests_is_refused_not_approximated():
    cands = [
        {
            "id": f"t{i:02d}",
            "venture_id": "va",
            "claim_id": "a1",
            "title": "t",
            "cost": "1",
            "effort_hours": "1",
            "value_score": "1",
        }
        for i in range(16)
    ]
    with pytest.raises(BudgetError, match="at most 15 eligible tests"):
        plan_research_budget(
            {
                "budget": {"currency": "USD", "cost_limit": "100", "effort_hours_limit": "100"},
                "venture_ids": ["va"],
                "candidates": cands,
            },
            CTX,
        )
