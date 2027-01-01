"""Generate Python golden outputs that the TypeScript domain must reproduce exactly (tests/parity)."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/api/src"))

from venture_os.services.concentration import ConcentrationError, analyze_concentration
from venture_os.services.dossier import evaluate_venture
from venture_os.services.economics import ScenarioError, assumption_breakpoints, run_scenario
from venture_os.services.evidence import verify_claim
from venture_os.services.export import to_markdown
from venture_os.services.research_budget import BudgetError, plan_research_budget
from venture_os.services.validation_dependencies import DependencyError, plan_dependencies

seed = json.loads((ROOT / "packages/fixtures/seed/ventures.json").read_text())
capture_dates = {s["id"]: s["retrieved_at"] for s in seed["snapshots"]}
dated_evidence = [{**e, "retrieved_at": capture_dates.get(e["snapshot_id"])} for e in seed["evidence"]]
EDGE = [
    {
        "name": "negative unit contribution",
        "inputs": {
            "currency": "USD",
            "months": 6,
            "starting_customers": "10",
            "new_customers_per_month": "2",
            "monthly_churn_rate": "0.1",
            "price_per_customer_monthly": "10",
            "variable_cost_per_customer_monthly": "12",
            "fixed_costs_monthly": "100",
            "cac_per_new_customer": "5",
            "starting_cash": "1000",
        },
    },
    {
        "name": "zero churn non burning",
        "inputs": {
            "currency": "USD",
            "months": 12,
            "starting_customers": "500",
            "new_customers_per_month": "0",
            "monthly_churn_rate": "0",
            "price_per_customer_monthly": "20",
            "variable_cost_per_customer_monthly": "2",
            "fixed_costs_monthly": "1000",
            "cac_per_new_customer": "0",
            "starting_cash": "0",
        },
    },
    {
        "name": "bdt without fx",
        "inputs": {
            "currency": "BDT",
            "months": 8,
            "starting_customers": "0",
            "new_customers_per_month": "33.3333",
            "new_customer_growth_rate_monthly": "-0.05",
            "monthly_churn_rate": "0.0725",
            "price_per_customer_monthly": "99.99",
            "variable_cost_per_customer_monthly": "0.015",
            "fixed_costs_monthly": "1234.565",
            "cac_per_new_customer": "77.125",
            "starting_cash": "5000.005",
            "step_costs": [
                {"label": "a", "every_customers": "7", "monthly_cost": "13.335"},
                {"label": "b", "every_customers": "25", "monthly_cost": "100"},
            ],
        },
    },
    {
        "name": "invalid churn",
        "inputs": {
            "currency": "USD",
            "months": 12,
            "starting_customers": "1",
            "new_customers_per_month": "1",
            "monthly_churn_rate": "1.5",
            "price_per_customer_monthly": "1",
            "variable_cost_per_customer_monthly": "0",
            "fixed_costs_monthly": "0",
            "cac_per_new_customer": "0",
            "starting_cash": "0",
        },
    },
    {
        "name": "annual frequency rejected",
        "inputs": {
            "currency": "USD",
            "frequency": "annual",
            "months": 12,
            "starting_customers": "1",
            "new_customers_per_month": "1",
            "monthly_churn_rate": "0.1",
            "price_per_customer_monthly": "1",
            "variable_cost_per_customer_monthly": "0",
            "fixed_costs_monthly": "0",
            "cac_per_new_customer": "0",
            "starting_cash": "0",
        },
    },
    {
        "name": "missing value",
        "inputs": {
            "currency": "USD",
            "months": 12,
            "starting_customers": "1",
            "new_customers_per_month": "",
            "monthly_churn_rate": "0.1",
            "price_per_customer_monthly": "1",
            "variable_cost_per_customer_monthly": "0",
            "fixed_costs_monthly": "0",
            "cac_per_new_customer": "0",
            "starting_cash": "0",
        },
    },
]


def run(inputs):
    try:
        return {"ok": run_scenario(inputs)}
    except ScenarioError as exc:
        return {"error": str(exc)}


snap = seed["snapshots"][0]
VERIFY = [
    {
        "text": "x",
        "kind": "OFFICIAL_STATISTIC",
        "quote": seed["evidence"][0]["excerpt"],
        "metric_value": "121.92",
        "metric_unit": "BDT per USD",
        "period": "2025",
        "geography": "BD",
    },
    {
        "text": "x",
        "kind": "OFFICIAL_STATISTIC",
        "quote": seed["evidence"][0]["excerpt"],
        "metric_value": "130",
        "metric_unit": "BDT per USD",
        "period": "2025",
        "geography": "BD",
    },
    {"text": "x", "kind": "DOCUMENTED_FACT", "quote": "a sentence that is not in the snapshot", "geography": "BD"},
    {
        "text": "Exchange rates rose because of policy",
        "kind": "DOCUMENTED_FACT",
        "quote": seed["evidence"][0]["excerpt"],
        "geography": "BD",
    },
    {"text": "x", "kind": "OFFICIAL_STATISTIC", "quote": seed["evidence"][0]["excerpt"], "geography": "IN"},
    {
        "text": "x",
        "kind": "OFFICIAL_STATISTIC",
        "quote": seed["evidence"][0]["excerpt"],
        "period": "2019",
        "geography": "BD",
    },
    {"text": "x", "kind": "HYPOTHESIS"},
]
BUDGET = json.loads((ROOT / "tests/fixtures/research_budget_fixtures.json").read_text())


def plan(request):
    try:
        return {"ok": plan_research_budget(request, BUDGET["context"])}
    except BudgetError as exc:
        return {"error": str(exc)}


DEPS = json.loads((ROOT / "tests/fixtures/validation_dependency_fixtures.json").read_text())


def deps(experiments):
    try:
        return {"ok": plan_dependencies(experiments)}
    except DependencyError as exc:
        return {"error": str(exc)}


CONC = json.loads((ROOT / "tests/fixtures/concentration_fixtures.json").read_text())


def conc(request):
    try:
        return {"ok": analyze_concentration(request)}
    except ConcentrationError as exc:
        return {"error": str(exc)}


golden = {
    "concentration": {c["name"]: conc(c["request"]) for c in CONC["cases"] + CONC["errors"]},
    "validation_dependencies": {c["name"]: deps(c["experiments"]) for c in DEPS["valid"] + DEPS["rejected"]},
    "research_budget": {c["name"]: plan(c["request"]) for c in BUDGET["cases"] + BUDGET["errors"]},
    "ventures": {v["id"]: evaluate_venture(v, evidence=dated_evidence) for v in seed["ventures"]},
    "scenarios": {s["id"]: run(s["inputs"]) for v in seed["ventures"] for s in v["scenarios"]},
    "assumption_breakpoints": {
        scenario["id"]: assumption_breakpoints(scenario["inputs"])
        for venture in seed["ventures"]
        for scenario in venture["scenarios"]
        if scenario["name"].startswith("Base")
    },
    "edge": [{"name": e["name"], "inputs": e["inputs"], "result": run(e["inputs"])} for e in EDGE],
    "verify": [{"claim": c, "result": verify_claim(c, snap)} for c in VERIFY],
}
clinicflow = next(v for v in seed["ventures"] if v["id"] == "clinicflow")
golden["clinicflow_markdown"] = to_markdown(clinicflow, golden["ventures"]["clinicflow"], seed["evidence"], "demo")
out = ROOT / "tests/parity/golden.json"
out.write_text(json.dumps(golden, indent=1, ensure_ascii=False) + "\n")
print("wrote", out)
