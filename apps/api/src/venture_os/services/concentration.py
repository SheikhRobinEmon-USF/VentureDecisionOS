"""Customer concentration risk: revenue mix metrics and a customer-loss rerun of the cash model.

TypeScript twin: packages/domain/src/concentration.ts. Golden fixtures keep both identical.

The revenue mix is a list of customers or segments with their current monthly revenue. Each entry's
share of that mix is applied to the scenario's modeled revenue: losing an entry from month M removes
its share of revenue and of variable cost in every month from M on. Fixed, step and acquisition costs
are unchanged, so the rerun shows the cash effect of the lost contribution alone. The base scenario is
never modified.
"""

from __future__ import annotations

from decimal import Decimal, InvalidOperation
from typing import Any

from .economics import ScenarioError, run_scenario

VERSION = "concentration-1.0.0"
MAX_ACCOUNTS = 25
KINDS = ("CUSTOMER", "SEGMENT")
# Policy thresholds on the largest entry's share of revenue, not a statistical standard.
MODERATE_AT = Decimal("0.10")
HIGH_AT = Decimal("0.25")
CENT = Decimal("0.01")
SHARE = Decimal("0.0001")
ZERO = Decimal(0)


class ConcentrationError(ValueError):
    pass


def _s(x: Decimal, places: Decimal = CENT) -> str:
    return str(x.quantize(places))


def _amount(v: Any, field: str) -> Decimal:
    if not isinstance(v, str) or not v.strip():
        raise ConcentrationError(f"{field} must be a decimal string")
    try:
        d = Decimal(v.strip())
    except InvalidOperation as exc:
        raise ConcentrationError(f"{field} is not a number") from exc
    if not d.is_finite() or d < 0:
        raise ConcentrationError(f"{field} must be zero or more")
    if -d.as_tuple().exponent > 2:  # type: ignore[operator]
        raise ConcentrationError(f"{field} has more than 2 decimal places")
    return d


def _outlook(rows: list[dict[str, Any]]) -> dict[str, Any]:
    low = min(rows, key=lambda r: (Decimal(r["cash_end"]), r["month"]))
    return {
        "ending_cash": rows[-1]["cash_end"],
        "lowest_cash": low["cash_end"],
        "lowest_cash_month": low["month"],
        "cash_out_month": next((r["month"] for r in rows if Decimal(r["cash_end"]) < 0), None),
        "break_even_month": next((r["month"] for r in rows if Decimal(r["operating_result"]) >= 0), None),
        "total_revenue": _s(sum((Decimal(r["revenue"]) for r in rows), ZERO)),
        "total_net_cash_flow": _s(sum((Decimal(r["net_cash_flow"]) for r in rows), ZERO)),
    }


def _apply_loss(base: list[dict[str, Any]], starting_cash: Decimal, share: Decimal, month: int) -> list[dict[str, Any]]:
    out, cash = [], starting_cash.quantize(CENT)
    for r in base:
        lost_rev = (Decimal(r["revenue"]) * share).quantize(CENT) if r["month"] >= month else ZERO
        lost_var = (Decimal(r["variable_costs"]) * share).quantize(CENT) if r["month"] >= month else ZERO
        revenue = Decimal(r["revenue"]) - lost_rev
        variable = Decimal(r["variable_costs"]) - lost_var
        operating = revenue - variable - Decimal(r["fixed_costs"])
        net = operating - Decimal(r["acquisition_spend"])
        cash += net
        out.append(
            {
                "month": r["month"],
                "revenue": _s(revenue),
                "lost_revenue": _s(lost_rev),
                "variable_costs": _s(variable),
                "operating_result": _s(operating),
                "net_cash_flow": _s(net),
                "cash_end": _s(cash),
            }
        )
    return out


def _normalize(request: dict[str, Any]) -> tuple[list[dict[str, Any]], Decimal, list[str], int]:
    accounts = request.get("accounts")
    if not isinstance(accounts, list) or not accounts:
        raise ConcentrationError("add at least one customer or segment")
    if len(accounts) > MAX_ACCOUNTS:
        raise ConcentrationError(f"at most {MAX_ACCOUNTS} customers or segments")
    seen: set[str] = set()
    norm = []
    for i, a in enumerate(accounts):
        aid = str(a.get("id") or "").strip()
        name = str(a.get("name") or "").strip()
        if not aid:
            raise ConcentrationError(f"accounts[{i}] needs an id")
        if aid in seen:
            raise ConcentrationError(f"duplicate account id {aid}")
        seen.add(aid)
        if not name:
            raise ConcentrationError(f"{aid} needs a name")
        kind = a.get("kind", "CUSTOMER")
        if kind not in KINDS:
            raise ConcentrationError(f"{aid} kind must be CUSTOMER or SEGMENT")
        norm.append(
            {
                "id": aid,
                "name": name,
                "kind": kind,
                "amount": _amount(a.get("monthly_revenue"), f"{aid} monthly revenue"),
            }
        )
    total = sum((a["amount"] for a in norm), ZERO)
    if total <= 0:
        raise ConcentrationError("total monthly revenue must be greater than zero")
    loss = request.get("loss") or {}
    lost = list(loss.get("account_ids") or [])
    if len(set(lost)) != len(lost):
        raise ConcentrationError("a lost account is listed twice")
    for aid in lost:
        if aid not in seen:
            raise ConcentrationError(f"unknown account {aid} in loss")
    month = loss.get("month", 1)
    if not isinstance(month, int) or isinstance(month, bool):
        raise ConcentrationError("loss month must be a whole number")
    return norm, total, lost, month


def analyze_concentration(request: dict[str, Any]) -> dict[str, Any]:
    accounts, total, lost, month = _normalize(request)
    try:
        base_run = run_scenario(request.get("scenario") or {}, sensitivity=False)
    except ScenarioError as exc:
        raise ConcentrationError(f"scenario: {exc}") from exc
    months = base_run["months"]
    if month < 1 or month > months:
        raise ConcentrationError(f"loss month must be between 1 and {months}")
    rows = base_run["rows"]
    starting_cash = Decimal(str(request["scenario"]["starting_cash"]))

    ranked = sorted(accounts, key=lambda a: (-a["amount"], a["id"]))
    shares = {a["id"]: a["amount"] / total for a in accounts}
    largest = ranked[0]
    top3 = sum((shares[a["id"]] for a in ranked[:3]), ZERO)
    hhi = sum((shares[a["id"]] * shares[a["id"]] for a in accounts), ZERO) * 10000
    running, half = ZERO, 0
    for a in ranked:
        running += shares[a["id"]]
        half += 1
        if running * 2 >= 1:
            break
    level = (
        "HIGH" if shares[largest["id"]] >= HIGH_AT else "MODERATE" if shares[largest["id"]] >= MODERATE_AT else "LOW"
    )

    base = _outlook(rows)

    def loss_of(ids: list[str]) -> dict[str, Any]:
        share = sum((shares[i] for i in ids), ZERO)
        after_rows = _apply_loss(rows, starting_cash, share, month)
        after = _outlook(after_rows)
        return {
            "share": share,
            "rows": after_rows,
            "after": after,
            "lost_revenue": _s(sum((Decimal(r["lost_revenue"]) for r in after_rows), ZERO)),
            "ending_cash_change": _s(Decimal(after["ending_cash"]) - Decimal(base["ending_cash"])),
        }

    single = []
    for a in ranked:
        r = loss_of([a["id"]])
        single.append(
            {
                "id": a["id"],
                "name": a["name"],
                "share": _s(r["share"], SHARE),
                "lost_revenue": r["lost_revenue"],
                "ending_cash_after": r["after"]["ending_cash"],
                "ending_cash_change": r["ending_cash_change"],
                "cash_out_month": r["after"]["cash_out_month"],
            }
        )
    single.sort(key=lambda x: (Decimal(x["ending_cash_change"]), x["id"]))

    combined = None
    if lost:
        r = loss_of(lost)
        combined = {
            "account_ids": sorted(lost, key=lambda i: [a["id"] for a in ranked].index(i)),
            "month": month,
            "lost_share": _s(r["share"], SHARE),
            "lost_revenue": r["lost_revenue"],
            "ending_cash_change": r["ending_cash_change"],
            "after": r["after"],
            "rows": [
                {
                    "month": b["month"],
                    "revenue_base": b["revenue"],
                    "revenue_after": a["revenue"],
                    "lost_revenue": a["lost_revenue"],
                    "cash_end_base": b["cash_end"],
                    "cash_end_after": a["cash_end"],
                }
                for b, a in zip(rows, r["rows"], strict=True)
            ],
        }

    return {
        "version": VERSION,
        "currency": base_run["currency"],
        "months": months,
        "loss_month": month,
        "total_monthly_revenue": _s(total),
        "accounts": [
            {
                "id": a["id"],
                "name": a["name"],
                "kind": a["kind"],
                "monthly_revenue": _s(a["amount"]),
                "share": _s(shares[a["id"]], SHARE),
                "rank": i + 1,
            }
            for i, a in enumerate(ranked)
        ],
        "concentration": {
            "largest": {"id": largest["id"], "name": largest["name"], "share": _s(shares[largest["id"]], SHARE)},
            "top3_share": _s(top3, SHARE),
            "hhi": _s(hhi),
            "accounts_for_half": half,
            "level": level,
        },
        "base": base,
        "single_loss": single,
        "loss": combined,
        "note": "Shares of the entered revenue mix are applied to modeled revenue. Fixed, step and acquisition costs are unchanged.",
    }
