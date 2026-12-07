"""Deterministic economics engine (PRD section 7).

All money uses Decimal with ROUND_HALF_EVEN. Customers are *expected* customer counts kept at 4 dp;
money is rounded to 2 dp per month. The TypeScript twin lives in packages/domain/src/economics.ts and is
checked against golden fixtures in tests/parity. Do not change one without the other.
"""

from __future__ import annotations

from decimal import ROUND_CEILING, ROUND_HALF_EVEN, Decimal, DecimalException, localcontext
from typing import Any

ENGINE_VERSION = "econ-1.0.0"
SUPPORTED_CURRENCIES = {"USD", "BDT"}
MONEY = Decimal("0.01")
QTY = Decimal("0.0001")
RATIO = Decimal("0.0001")
SENSITIVITY_DRIVERS = (
    "price_per_customer_monthly",
    "variable_cost_per_customer_monthly",
    "fixed_costs_monthly",
    "monthly_churn_rate",
    "cac_per_new_customer",
    "new_customers_per_month",
)


class ScenarioError(ValueError):
    """Raised for invalid or inconsistent scenario inputs. Never silently coerced."""


def _d(value: Any, field: str) -> Decimal:
    if value is None or value == "":
        raise ScenarioError(f"{field} is missing")
    if isinstance(value, float):
        raise ScenarioError(f"{field} must be a decimal string, not a binary float")
    try:
        out = Decimal(str(value))
    except Exception as exc:
        raise ScenarioError(f"{field} is not a number") from exc
    if not out.is_finite():
        raise ScenarioError(f"{field} must be finite")
    return out


def _m(x: Decimal) -> Decimal:
    return x.quantize(MONEY, rounding=ROUND_HALF_EVEN)


def _q(x: Decimal) -> Decimal:
    return x.quantize(QTY, rounding=ROUND_HALF_EVEN)


def _s(x: Decimal | None, places: Decimal = MONEY) -> str | None:
    if x is None:
        return None
    return str(x.quantize(places, rounding=ROUND_HALF_EVEN))


def _ceil(x: Decimal) -> Decimal:
    return x.to_integral_value(rounding=ROUND_CEILING)


def normalize_inputs(raw: dict[str, Any]) -> dict[str, Any]:
    currency = raw.get("currency")
    if currency not in SUPPORTED_CURRENCIES:
        raise ScenarioError(f"currency must be one of {sorted(SUPPORTED_CURRENCIES)}")
    if raw.get("frequency", "monthly") != "monthly":
        raise ScenarioError("all flow inputs must be monthly; convert annual figures explicitly before entry")
    months = raw.get("months")
    if not isinstance(months, int) or isinstance(months, bool) or not 6 <= months <= 24:
        raise ScenarioError("months must be an integer between 6 and 24")
    fields = {
        "starting_customers": _d(raw.get("starting_customers"), "starting_customers"),
        "new_customers_per_month": _d(raw.get("new_customers_per_month"), "new_customers_per_month"),
        "new_customer_growth_rate_monthly": _d(
            raw.get("new_customer_growth_rate_monthly", "0"), "new_customer_growth_rate_monthly"
        ),
        "monthly_churn_rate": _d(raw.get("monthly_churn_rate"), "monthly_churn_rate"),
        "price_per_customer_monthly": _d(raw.get("price_per_customer_monthly"), "price_per_customer_monthly"),
        "variable_cost_per_customer_monthly": _d(
            raw.get("variable_cost_per_customer_monthly"), "variable_cost_per_customer_monthly"
        ),
        "fixed_costs_monthly": _d(raw.get("fixed_costs_monthly"), "fixed_costs_monthly"),
        "cac_per_new_customer": _d(raw.get("cac_per_new_customer"), "cac_per_new_customer"),
        "starting_cash": _d(raw.get("starting_cash"), "starting_cash"),
    }
    for k, v in fields.items():
        if k == "new_customer_growth_rate_monthly":
            if v < Decimal("-1") or v > Decimal("1"):
                raise ScenarioError("new_customer_growth_rate_monthly must be between -1 and 1")
        elif v < 0:
            raise ScenarioError(f"{k} cannot be negative")
    if fields["monthly_churn_rate"] > 1:
        raise ScenarioError("monthly_churn_rate is a monthly fraction between 0 and 1")
    steps = []
    for i, step in enumerate(raw.get("step_costs") or []):
        every = _d(step.get("every_customers"), f"step_costs[{i}].every_customers")
        cost = _d(step.get("monthly_cost"), f"step_costs[{i}].monthly_cost")
        if every <= 0 or cost < 0:
            raise ScenarioError(f"step_costs[{i}] needs every_customers > 0 and monthly_cost >= 0")
        steps.append({"label": str(step.get("label") or f"Step {i + 1}"), "every": every, "cost": cost})
    fx = raw.get("fx") or None
    fx_rate = None
    if fx and fx.get("usd_to_local") not in (None, ""):
        fx_rate = _d(fx.get("usd_to_local"), "fx.usd_to_local")
        if fx_rate <= 0:
            raise ScenarioError("fx.usd_to_local must be positive (1 USD = X local currency)")
    if currency == "USD":
        fx_rate = Decimal("1")
    return {
        "currency": currency,
        "months": months,
        **fields,
        "steps": steps,
        "fx_rate": fx_rate,
        "fx_date": (fx or {}).get("rate_date"),
        "fx_source": (fx or {}).get("source_id"),
    }


def _step_count(paying: Decimal, every: Decimal) -> Decimal:
    if paying <= 0:
        return Decimal(0)
    return max(Decimal(0), _ceil(paying / every) - 1)


def _simulate(n: dict[str, Any]) -> list[dict[str, Decimal]]:
    rows: list[dict[str, Decimal]] = []
    customers = _q(n["starting_customers"])
    cash = _m(n["starting_cash"])
    growth = Decimal(1) + n["new_customer_growth_rate_monthly"]
    for month in range(1, n["months"] + 1):
        start = customers
        new = _q(n["new_customers_per_month"] * (growth ** (month - 1)))
        churned = _q(start * n["monthly_churn_rate"])
        end = _q(start + new - churned)
        revenue = _m(end * n["price_per_customer_monthly"])
        variable = _m(end * n["variable_cost_per_customer_monthly"])
        contribution = revenue - variable
        step_cost = Decimal(0)
        step_units = Decimal(0)
        for step in n["steps"]:
            count = _step_count(end, step["every"])
            step_units += count
            step_cost += count * step["cost"]
        step_cost = _m(step_cost)
        fixed = _m(n["fixed_costs_monthly"]) + step_cost
        acquisition = _m(new * n["cac_per_new_customer"])
        operating = contribution - fixed
        net = operating - acquisition
        cash_start = cash
        cash = cash + net
        rows.append(
            {
                "month": Decimal(month),
                "customers_start": start,
                "new_customers": new,
                "churned_customers": churned,
                "customers_end": end,
                "revenue": revenue,
                "variable_costs": variable,
                "contribution": contribution,
                "step_costs": step_cost,
                "step_units": step_units,
                "fixed_costs": fixed,
                "acquisition_spend": acquisition,
                "operating_result": operating,
                "net_cash_flow": net,
                "cash_start": cash_start,
                "cash_end": cash,
            }
        )
        customers = end
    return rows


def _summary(n: dict[str, Any], rows: list[dict[str, Decimal]]) -> dict[str, Any]:
    price = n["price_per_customer_monthly"]
    vc = n["variable_cost_per_customer_monthly"]
    fixed = n["fixed_costs_monthly"]
    churn = n["monthly_churn_rate"]
    cac = n["cac_per_new_customer"]
    unit_contribution = price - vc
    margin = (unit_contribution / price) if price > 0 else None
    break_even_customers = _ceil(fixed / unit_contribution) if unit_contribution > 0 else None
    ltv = None
    ltv_note = "undefined: needs churn > 0 and positive contribution margin"
    if margin is not None and margin > 0 and churn > 0:
        ltv = price * margin / churn
        ltv_note = "rough heuristic: ARPA x contribution margin / monthly churn; not financial advice"
    ltv_to_cac = (ltv / cac) if (ltv is not None and cac > 0) else None
    first = rows[0]
    burn = -first["net_cash_flow"]
    if burn > 0:
        runway: Decimal | None = n["starting_cash"] / burn
        runway_state = "BURNING"
    else:
        runway = None
        runway_state = "NON_BURNING"
    break_even_month = next((int(r["month"]) for r in rows if r["operating_result"] >= 0), None)
    cash_positive_month = next((int(r["month"]) for r in rows if r["net_cash_flow"] >= 0), None)
    cash_out_month = next((int(r["month"]) for r in rows if r["cash_end"] < 0), None)
    breakpoints = []
    prev_units = Decimal(0)
    for r in rows:
        if r["step_units"] > prev_units:
            breakpoints.append(
                {
                    "month": int(r["month"]),
                    "customers": _s(r["customers_end"], QTY),
                    "step_units": int(r["step_units"]),
                    "step_costs": _s(r["step_costs"]),
                }
            )
        prev_units = r["step_units"]
    last = rows[-1]
    totals = {
        k: sum((r[k] for r in rows), Decimal(0))
        for k in ("revenue", "variable_costs", "fixed_costs", "acquisition_spend", "net_cash_flow")
    }
    usd = None
    if n["fx_rate"] is not None:
        rate = n["fx_rate"]
        usd = {
            "rate_usd_to_local": str(rate),
            "direction": f"1 USD = {rate} {n['currency']}",
            "rate_date": n["fx_date"],
            "source_id": n["fx_source"],
            "final_month_revenue_usd": _s(last["revenue"] / rate),
            "total_revenue_usd": _s(totals["revenue"] / rate),
            "ending_cash_usd": _s(last["cash_end"] / rate),
        }
    return {
        "unit_contribution": _s(unit_contribution),
        "contribution_margin": _s(margin, RATIO),
        "break_even_customers": int(break_even_customers) if break_even_customers is not None else None,
        "break_even_note": "base fixed costs only; capacity step costs excluded"
        if break_even_customers is not None
        else "undefined: price does not exceed variable cost per customer",
        "break_even_month": break_even_month,
        "cash_positive_month": cash_positive_month,
        "cash_out_month": cash_out_month,
        "ltv": _s(ltv),
        "ltv_note": ltv_note,
        "ltv_to_cac": _s(ltv_to_cac, RATIO),
        "runway_months": _s(runway, Decimal("0.1")),
        "runway_state": runway_state,
        "ending_customers": _s(last["customers_end"], QTY),
        "ending_cash": _s(last["cash_end"]),
        "total_revenue": _s(totals["revenue"]),
        "total_net_cash_flow": _s(totals["net_cash_flow"]),
        "scaling_breakpoints": breakpoints,
        "usd": usd,
    }


def _row_out(r: dict[str, Decimal]) -> dict[str, Any]:
    out: dict[str, Any] = {"month": int(r["month"])}
    for k, v in r.items():
        if k == "month":
            continue
        if k == "step_units":
            out[k] = int(v)
        elif k.startswith("customers") or k in ("new_customers", "churned_customers"):
            out[k] = _s(v, QTY)
        else:
            out[k] = _s(v)
    return out


def _with(raw: dict[str, Any], field: str, factor: Decimal) -> dict[str, Any]:
    changed = dict(raw)
    base = Decimal(str(raw[field]))
    value = base * factor
    if field == "monthly_churn_rate":
        value = min(value, Decimal(1))
    changed[field] = str(value)
    return changed


def run_scenario(raw: dict[str, Any], *, sensitivity: bool = True) -> dict[str, Any]:
    with localcontext() as ctx:
        ctx.prec = 28
        ctx.rounding = ROUND_HALF_EVEN
        n = normalize_inputs(raw)
        rows = _simulate(n)
        result: dict[str, Any] = {
            "engine_version": ENGINE_VERSION,
            "currency": n["currency"],
            "months": n["months"],
            "rows": [_row_out(r) for r in rows],
            "summary": _summary(n, rows),
        }
        if sensitivity:
            sens = []
            for field in SENSITIVITY_DRIVERS:
                entry: dict[str, Any] = {"driver": field}
                for label, factor in (("low", Decimal("0.8")), ("high", Decimal("1.2"))):
                    alt = run_scenario(_with(raw, field, factor), sensitivity=False)["summary"]
                    entry[label] = {
                        "ending_cash": alt["ending_cash"],
                        "break_even_customers": alt["break_even_customers"],
                    }
                base_cash = Decimal(result["summary"]["ending_cash"])
                swing = abs(Decimal(entry["high"]["ending_cash"]) - Decimal(entry["low"]["ending_cash"]))
                entry["ending_cash_swing"] = _s(swing)
                entry["base_ending_cash"] = _s(base_cash)
                sens.append(entry)
            sens.sort(key=lambda e: (-Decimal(e["ending_cash_swing"]), e["driver"]))
            result["sensitivity"] = sens
        return result


def _assumption_breakpoint(n: dict[str, Any], rows: list[dict[str, Decimal]], driver: str) -> dict[str, Any]:
    current = n[driver]
    step = QTY if driver in ("monthly_churn_rate", "new_customers_per_month") else MONEY
    maximum = (
        Decimal(1)
        if driver == "monthly_churn_rate"
        else max(current * 4, 100 if driver == "new_customers_per_month" else 10_000)
    )
    too_wide = maximum / step >= Decimal("1e25") or current + step == current
    first = -int(current // step) if not too_wide else 0
    last = int((maximum - current) // step) if not too_wide else 0

    def value(tick: int) -> Decimal:
        return current + tick * step

    def plain(number: Decimal) -> str:
        whole, dot, fraction = format(number, "f").partition(".")
        remainder = fraction.rstrip("0")
        return whole + (dot + remainder if remainder else "")

    def minimum(result: list[dict[str, Decimal]]) -> dict[str, Decimal]:
        return min(result, key=lambda row: row["cash_end"])

    def point(tick: int, result: list[dict[str, Decimal]]) -> dict[str, Any]:
        low = minimum(result)
        return {"value": plain(value(tick)), "minimum_cash": format(low["cash_end"], ".2f"), "month": int(low["month"])}

    baseline_viable = minimum(rows)["cash_end"] >= 0
    out = {
        "driver": driver,
        "baseline": point(0, rows),
        "viable": None,
        "unviable": None,
        "relative_distance": None,
        "status": "outside_range",
        "range": {"min": plain(value(first)), "max": plain(value(last)), "increment": plain(step)},
    }
    if too_wide:
        out["range"] = {"min": "0", "max": plain(maximum), "increment": plain(step)}
        return {**out, "status": "search_limit"}

    samples: dict[int, list[dict[str, Decimal]]] = {}

    def sample(tick: int) -> list[dict[str, Decimal]]:
        if tick not in samples:
            samples[tick] = _simulate({**n, driver: value(tick)})
        return samples[tick]

    def may_change(a: list[dict[str, Decimal]], b: list[dict[str, Decimal]]) -> bool:
        # Bound cash using the endpoint extrema of each individually monotone component.
        balance = rows[0]["cash_start"]
        income, expense = (min, max) if baseline_viable else (max, min)
        for left, right in zip(a, b, strict=True):
            balance += income(left["revenue"], right["revenue"])
            for field in ("variable_costs", "fixed_costs", "acquisition_spend"):
                balance -= expense(left[field], right[field])
            if balance < 0:
                return baseline_viable
        return not baseline_viable

    def search(near: int, far: int) -> int | None:
        if len(samples) >= 192:
            raise OverflowError("breakpoint search limit")
        a = sample(near)
        if (minimum(a)["cash_end"] >= 0) != baseline_viable:
            return near
        if near == far or not may_change(a, sample(far)):
            return None
        direction = 1 if far > near else -1
        mid = near + direction * (abs(far - near) // 2)
        closer = search(near, mid)
        return closer if closer is not None else search(mid + direction, far)

    try:
        lower = search(-1, first) if first < 0 else None
        limit = min(last, abs(lower)) if lower is not None else last
        upper = search(1, limit) if limit > 0 else None
    except (OverflowError, DecimalException):
        return {**out, "status": "search_limit"}
    boundary = lower if lower is not None and (upper is None or abs(lower) <= upper) else upper
    if boundary is None:
        return out

    changed = point(boundary, sample(boundary))
    adjacent_tick = boundary + (1 if boundary < 0 else -1)
    adjacent = point(adjacent_tick, sample(adjacent_tick) if adjacent_tick else rows)
    return {
        **out,
        "status": "found",
        "viable": adjacent if baseline_viable else changed,
        "unviable": changed if baseline_viable else adjacent,
        "relative_distance": format(abs(boundary) * step / current, ".8f") if current else None,
    }


def assumption_breakpoints(raw: dict[str, Any]) -> list[dict[str, Any]]:
    with localcontext() as ctx:
        ctx.prec = 28
        ctx.rounding = ROUND_HALF_EVEN
        n = normalize_inputs(raw)
        rows = _simulate(n)
        entries = [_assumption_breakpoint(n, rows, driver) for driver in SENSITIVITY_DRIVERS]
        return sorted(
            entries,
            key=lambda row: (
                row["relative_distance"] is None,
                Decimal(row["relative_distance"] or "0"),
                row["status"] != "found",
            ),
        )
