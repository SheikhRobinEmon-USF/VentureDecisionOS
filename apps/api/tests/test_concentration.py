"""Customer concentration: hand-checked fixtures, an independent exact-fraction oracle and properties."""

import json
from decimal import ROUND_HALF_EVEN, Decimal
from fractions import Fraction
from pathlib import Path

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from venture_os.services.concentration import ConcentrationError, analyze_concentration
from venture_os.services.economics import run_scenario

FIX = json.loads((Path(__file__).resolve().parents[3] / "tests/fixtures/concentration_fixtures.json").read_text())


def _round(f: Fraction) -> Fraction:
    scaled = f * 100
    floor = scaled.numerator // scaled.denominator
    rem = scaled - floor
    if rem > Fraction(1, 2) or (rem == Fraction(1, 2) and floor % 2 == 1):
        floor += 1
    return Fraction(floor, 100)


def money(f: Fraction) -> str:
    return str((Decimal(f.numerator) / Decimal(f.denominator)).quantize(Decimal("0.01"), rounding=ROUND_HALF_EVEN))


def oracle(request):
    """Reference written separately from the service: exact fractions, cents rounded per month."""
    amounts = {a["id"]: Fraction(a["monthly_revenue"]) for a in request["accounts"]}
    total = sum(amounts.values())
    shares = {k: v / total for k, v in amounts.items()}
    rows = run_scenario(request["scenario"], sensitivity=False)["rows"]
    month = request["loss"]["month"]
    lost = sum((shares[i] for i in request["loss"]["account_ids"]), Fraction(0))
    cash = Fraction(request["scenario"]["starting_cash"])
    lost_total = Fraction(0)
    cash_out = None
    for r in rows:
        rev, var = Fraction(r["revenue"]), Fraction(r["variable_costs"])
        lr = _round(rev * lost) if r["month"] >= month else Fraction(0)
        lv = _round(var * lost) if r["month"] >= month else Fraction(0)
        lost_total += lr
        cash += (rev - lr) - (var - lv) - Fraction(r["fixed_costs"]) - Fraction(r["acquisition_spend"])
        if cash < 0 and cash_out is None:
            cash_out = r["month"]
    hhi = sum(s * s for s in shares.values()) * 10000
    return {
        "largest": max(shares.values()),
        "hhi": hhi,
        "lost_revenue": money(lost_total),
        "ending_cash_after": money(cash),
        "cash_out_month": cash_out,
        "base_ending_cash": rows[-1]["cash_end"],
    }


def near(s: str, f: Fraction, places: int) -> bool:
    return Decimal(s) == (Decimal(f.numerator) / Decimal(f.denominator)).quantize(
        Decimal(1).scaleb(-places), rounding=ROUND_HALF_EVEN
    )


@pytest.mark.parametrize("case", FIX["cases"], ids=[c["name"] for c in FIX["cases"]])
def test_fixture_reconciles_with_oracle(case):
    r = analyze_concentration(case["request"])
    o = oracle(case["request"])
    assert near(r["concentration"]["largest"]["share"], o["largest"], 4)
    assert near(r["concentration"]["hhi"], o["hhi"], 2)
    assert r["base"]["ending_cash"] == o["base_ending_cash"]
    if case["request"]["loss"]["account_ids"]:
        assert r["loss"]["lost_revenue"] == o["lost_revenue"]
        assert r["loss"]["after"]["ending_cash"] == o["ending_cash_after"]
        assert r["loss"]["after"]["cash_out_month"] == o["cash_out_month"]
        assert Decimal(r["loss"]["ending_cash_change"]) == Decimal(o["ending_cash_after"]) - Decimal(
            o["base_ending_cash"]
        )
    else:
        assert r["loss"] is None


@pytest.mark.parametrize("case", [c for c in FIX["cases"] if "expected" in c], ids=lambda c: c["name"])
def test_hand_checked_values(case):
    r = analyze_concentration(case["request"])
    exp = case["expected"]
    c = r["concentration"]
    checks = {
        "largest_share": c["largest"]["share"],
        "top3_share": c["top3_share"],
        "hhi": c["hhi"],
        "accounts_for_half": c["accounts_for_half"],
        "level": c["level"],
        "base_ending_cash": r["base"]["ending_cash"],
        "order": [a["id"] for a in r["accounts"]],
    }
    if r["loss"]:
        checks |= {
            "lost_revenue": r["loss"]["lost_revenue"],
            "ending_cash_after": r["loss"]["after"]["ending_cash"],
            "ending_cash_change": r["loss"]["ending_cash_change"],
            "cash_out_month": r["loss"]["after"]["cash_out_month"],
            "lost_share": r["loss"]["lost_share"],
        }
    else:
        checks["loss"] = None
    if "single_largest_change" in exp:
        checks["single_largest_change"] = next(x for x in r["single_loss"] if x["id"] == c["largest"]["id"])[
            "ending_cash_change"
        ]
    for k, v in exp.items():
        assert checks[k] == v, k


@pytest.mark.parametrize("case", FIX["errors"], ids=[c["name"] for c in FIX["errors"]])
def test_invalid_requests_compute_nothing(case):
    with pytest.raises(ConcentrationError, match=case["error"]):
        analyze_concentration(case["request"])


def test_the_base_scenario_is_not_modified():
    case = FIX["cases"][13]
    before = json.dumps(case["request"], sort_keys=True)
    analyze_concentration(case["request"])
    assert json.dumps(case["request"], sort_keys=True) == before


def test_single_loss_is_sorted_worst_first_and_covers_every_account():
    r = analyze_concentration(FIX["cases"][0]["request"])
    changes = [Decimal(x["ending_cash_change"]) for x in r["single_loss"]]
    assert changes == sorted(changes)
    assert {x["id"] for x in r["single_loss"]} == {a["id"] for a in r["accounts"]}


SMALL = FIX["cases"][0]["request"]["scenario"]
amount = st.integers(0, 100000).map(lambda n: f"{n // 100}.{n % 100:02d}")


@settings(max_examples=150, deadline=None)
@given(amounts=st.lists(amount, min_size=1, max_size=12), month=st.integers(1, 6), pick=st.data())
def test_properties(amounts, month, pick):
    if sum(Decimal(a) for a in amounts) == 0:
        return
    accounts = [
        {"id": f"a{i:02d}", "name": f"A {i}", "kind": "CUSTOMER", "monthly_revenue": a} for i, a in enumerate(amounts)
    ]
    ids = pick.draw(st.lists(st.sampled_from([a["id"] for a in accounts]), unique=True))
    req = {"scenario": SMALL, "accounts": accounts, "loss": {"account_ids": ids, "month": month}}
    r = analyze_concentration(req)
    c = r["concentration"]
    n = len(accounts)
    # HHI lies between a perfectly even mix and a single customer.
    assert Decimal(10000) / n - Decimal("0.01") <= Decimal(c["hhi"]) <= 10000
    assert Decimal(c["largest"]["share"]) <= Decimal(c["top3_share"]) <= 1
    assert 1 <= c["accounts_for_half"] <= n
    # Shares are rounded for display; they still add up to one within rounding.
    assert abs(sum(Decimal(a["share"]) for a in r["accounts"]) - 1) <= Decimal("0.00005") * n
    # Losing customers never adds cash, and the base outlook does not depend on the loss.
    base = analyze_concentration({**req, "loss": {"account_ids": [], "month": month}})
    assert base["base"] == r["base"]
    if r["loss"]:
        assert Decimal(r["loss"]["ending_cash_change"]) <= 0
        assert (
            r["loss"]
            == analyze_concentration({**req, "loss": {"account_ids": list(reversed(ids)), "month": month}})["loss"]
        )
    # A later loss never costs more than an earlier one.
    if ids and month < 6:
        later = analyze_concentration({**req, "loss": {"account_ids": ids, "month": month + 1}})
        assert Decimal(later["loss"]["after"]["ending_cash"]) >= Decimal(r["loss"]["after"]["ending_cash"])
    # Account order in the request does not change the result.
    assert analyze_concentration({**req, "accounts": list(reversed(accounts))}) == r
