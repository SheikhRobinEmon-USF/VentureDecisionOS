from decimal import Decimal

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from venture_os.services.economics import ScenarioError, assumption_breakpoints, run_scenario

BASE = {
    "currency": "USD",
    "months": 12,
    "starting_customers": "0",
    "new_customers_per_month": "10",
    "monthly_churn_rate": "0.05",
    "price_per_customer_monthly": "100",
    "variable_cost_per_customer_monthly": "20",
    "fixed_costs_monthly": "4000",
    "cac_per_new_customer": "300",
    "starting_cash": "50000",
}


def test_formulas_by_hand():
    r = run_scenario(BASE, sensitivity=False)
    m1 = r["rows"][0]
    assert m1["customers_end"] == "10.0000"
    assert m1["revenue"] == "1000.00"
    assert m1["contribution"] == "800.00"
    assert m1["operating_result"] == "-3200.00"
    assert m1["net_cash_flow"] == "-6200.00"
    s = r["summary"]
    assert s["break_even_customers"] == 50  # ceil(4000 / 80)
    assert s["contribution_margin"] == "0.8000"
    assert s["ltv"] == "1600.00"  # 100 * 0.8 / 0.05
    assert s["runway_months"] == "8.1"  # 50000 / 6200


def test_break_even_undefined_when_no_contribution():
    s = run_scenario({**BASE, "variable_cost_per_customer_monthly": "100"}, sensitivity=False)["summary"]
    assert s["break_even_customers"] is None
    assert s["ltv"] is None


def test_fx_direction_and_ppp_never_used():
    r = run_scenario(
        {**BASE, "currency": "BDT", "fx": {"usd_to_local": "121.92", "rate_date": "2025"}}, sensitivity=False
    )
    assert r["summary"]["usd"]["direction"] == "1 USD = 121.92 BDT"
    last = Decimal(r["rows"][-1]["revenue"])
    assert Decimal(r["summary"]["usd"]["final_month_revenue_usd"]) == (last / Decimal("121.92")).quantize(
        Decimal("0.01")
    )


def test_missing_fx_shows_missing_not_zero():
    r = run_scenario({**BASE, "currency": "BDT"}, sensitivity=False)
    assert r["summary"]["usd"] is None


@pytest.mark.parametrize(
    ("patch", "msg"),
    [
        ({"monthly_churn_rate": "1.2"}, "monthly fraction"),
        ({"months": 30}, "between 6 and 24"),
        ({"frequency": "annual"}, "monthly"),
        ({"price_per_customer_monthly": 1.5}, "binary float"),
        ({"currency": "EUR"}, "currency"),
        ({"starting_customers": "-1"}, "negative"),
        ({"fixed_costs_monthly": ""}, "missing"),
    ],
)
def test_invalid_inputs_rejected(patch, msg):
    with pytest.raises(ScenarioError, match=msg):
        run_scenario({**BASE, **patch})


def test_step_cost_breakpoint():
    r = run_scenario(
        {
            **BASE,
            "new_customers_per_month": "30",
            "step_costs": [{"label": "Support", "every_customers": "50", "monthly_cost": "3000"}],
        },
        sensitivity=False,
    )
    bp = r["summary"]["scaling_breakpoints"]
    assert bp and bp[0]["step_units"] == 1


@settings(max_examples=60, deadline=None)
@given(price=st.integers(1, 5000), vc=st.integers(0, 5000), churn=st.integers(0, 100), new=st.integers(0, 200))
def test_cash_identity_and_determinism(price, vc, churn, new):
    inp = {
        **BASE,
        "price_per_customer_monthly": str(price),
        "variable_cost_per_customer_monthly": str(vc),
        "monthly_churn_rate": str(Decimal(churn) / 100),
        "new_customers_per_month": str(new),
    }
    a = run_scenario(inp, sensitivity=False)
    assert a == run_scenario(inp, sensitivity=False)
    total = sum(Decimal(r["net_cash_flow"]) for r in a["rows"])
    assert Decimal(a["summary"]["ending_cash"]) == Decimal(BASE["starting_cash"]) + total
    for r in a["rows"]:
        assert Decimal(r["customers_end"]) >= 0


def test_demand_breakpoint_inside_a_nonmonotone_capacity_range():
    # Each month demand replaces everyone who churned. Only the range
    # near one subscriber covers fixed costs before the support hire.
    inputs = {
        **BASE,
        "months": 6,
        "new_customers_per_month": "0",
        "monthly_churn_rate": "1",
        "price_per_customer_monthly": "1",
        "variable_cost_per_customer_monthly": "0",
        "fixed_costs_monthly": "1",
        "cac_per_new_customer": "0",
        "starting_cash": "0",
        "step_costs": [{"every_customers": "1", "monthly_cost": "10"}],
    }
    demand = next(row for row in assumption_breakpoints(inputs) if row["driver"] == "new_customers_per_month")
    assert demand["status"] == "found"
    assert demand["viable"] == {"value": "0.995", "minimum_cash": "0.00", "month": 1}
    assert demand["unviable"]["value"] == "0.9949"
    for side, viable in (("viable", True), ("unviable", False)):
        result = run_scenario({**inputs, "new_customers_per_month": demand[side]["value"]}, sensitivity=False)
        assert (result["summary"]["cash_out_month"] is None) == viable
    assert (
        run_scenario({**inputs, "new_customers_per_month": "100"}, sensitivity=False)["summary"]["cash_out_month"] == 1
    )
