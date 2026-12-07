/**
 * Deterministic economics engine. TypeScript twin of apps/api/src/venture_os/services/economics.py.
 * Golden fixtures in tests/parity keep both identical. Change both or neither.
 */
import { D, type Dec, ceil, plain, q, s } from "./decimal";

export const ENGINE_VERSION = "econ-1.0.0";
export const SUPPORTED_CURRENCIES = ["USD", "BDT"] as const;
export type Currency = (typeof SUPPORTED_CURRENCIES)[number];
export const SENSITIVITY_DRIVERS = [
  "price_per_customer_monthly",
  "variable_cost_per_customer_monthly",
  "fixed_costs_monthly",
  "monthly_churn_rate",
  "cac_per_new_customer",
  "new_customers_per_month",
] as const;

export interface StepCost { label?: string; every_customers: string; monthly_cost: string }
export interface FxInput { usd_to_local: string | null; rate_date?: string | null; source_id?: string | null }
export interface ScenarioInputs {
  currency: Currency;
  frequency?: "monthly";
  months: number;
  starting_customers: string;
  new_customers_per_month: string;
  new_customer_growth_rate_monthly?: string;
  monthly_churn_rate: string;
  price_per_customer_monthly: string;
  variable_cost_per_customer_monthly: string;
  fixed_costs_monthly: string;
  cac_per_new_customer: string;
  starting_cash: string;
  step_costs?: StepCost[];
  fx?: FxInput | null;
  assumption_claim_ids?: Partial<Record<AssumptionDriver, string>>;
}

export class ScenarioError extends Error {}

const num = (v: unknown, field: string): Dec => {
  if (v === null || v === undefined || v === "") throw new ScenarioError(`${field} is missing`);
  if (typeof v === "number") throw new ScenarioError(`${field} must be a decimal string, not a binary float`);
  let out: Dec;
  try { out = new D(String(v).trim()); } catch { throw new ScenarioError(`${field} is not a number`); }
  if (!out.isFinite()) throw new ScenarioError(`${field} must be finite`);
  return out;
};

const FIELDS = [
  "starting_customers", "new_customers_per_month", "new_customer_growth_rate_monthly", "monthly_churn_rate",
  "price_per_customer_monthly", "variable_cost_per_customer_monthly", "fixed_costs_monthly", "cac_per_new_customer", "starting_cash",
] as const;
type Field = (typeof FIELDS)[number];

interface Norm {
  currency: Currency; months: number; f: Record<Field, Dec>;
  steps: { label: string; every: Dec; cost: Dec }[];
  fxRate: Dec | null; fxDate: string | null; fxSource: string | null;
}

export function normalizeInputs(raw: ScenarioInputs): Norm {
  if (!SUPPORTED_CURRENCIES.includes(raw.currency)) throw new ScenarioError(`currency must be one of ${JSON.stringify([...SUPPORTED_CURRENCIES].sort())}`);
  if ((raw.frequency ?? "monthly") !== "monthly") throw new ScenarioError("all flow inputs must be monthly; convert annual figures explicitly before entry");
  if (!Number.isInteger(raw.months) || raw.months < 6 || raw.months > 24) throw new ScenarioError("months must be an integer between 6 and 24");
  const f = {} as Record<Field, Dec>;
  for (const k of FIELDS) {
    const v = k === "new_customer_growth_rate_monthly" ? (raw[k] ?? "0") : raw[k];
    f[k] = num(v, k);
  }
  for (const k of FIELDS) {
    if (k === "new_customer_growth_rate_monthly") {
      if (f[k].lt(-1) || f[k].gt(1)) throw new ScenarioError("new_customer_growth_rate_monthly must be between -1 and 1");
    } else if (f[k].lt(0)) throw new ScenarioError(`${k} cannot be negative`);
  }
  if (f.monthly_churn_rate.gt(1)) throw new ScenarioError("monthly_churn_rate is a monthly fraction between 0 and 1");
  const steps = (raw.step_costs ?? []).map((st, i) => {
    const every = num(st.every_customers, `step_costs[${i}].every_customers`);
    const cost = num(st.monthly_cost, `step_costs[${i}].monthly_cost`);
    if (every.lte(0) || cost.lt(0)) throw new ScenarioError(`step_costs[${i}] needs every_customers > 0 and monthly_cost >= 0`);
    return { label: st.label || `Step ${i + 1}`, every, cost };
  });
  const fx = raw.fx ?? null;
  let fxRate: Dec | null = null;
  if (fx && fx.usd_to_local !== null && fx.usd_to_local !== undefined && fx.usd_to_local !== "") {
    fxRate = num(fx.usd_to_local, "fx.usd_to_local");
    if (fxRate.lte(0)) throw new ScenarioError("fx.usd_to_local must be positive (1 USD = X local currency)");
  }
  if (raw.currency === "USD") fxRate = new D(1);
  return { currency: raw.currency, months: raw.months, f, steps, fxRate, fxDate: fx?.rate_date ?? null, fxSource: fx?.source_id ?? null };
}

const ZERO = new D(0);
const stepCount = (paying: Dec, every: Dec): Dec => (paying.lte(0) ? ZERO : D.max(ZERO, ceil(paying.div(every)).minus(1)));

interface Row {
  month: number; customers_start: Dec; new_customers: Dec; churned_customers: Dec; customers_end: Dec;
  revenue: Dec; variable_costs: Dec; contribution: Dec; step_costs: Dec; step_units: Dec; fixed_costs: Dec;
  acquisition_spend: Dec; operating_result: Dec; net_cash_flow: Dec; cash_start: Dec; cash_end: Dec;
}

function simulate(n: Norm): Row[] {
  const rows: Row[] = [];
  let customers = q(n.f.starting_customers, 4);
  let cash = q(n.f.starting_cash, 2);
  const growth = new D(1).plus(n.f.new_customer_growth_rate_monthly);
  for (let month = 1; month <= n.months; month++) {
    const start = customers;
    const nw = q(n.f.new_customers_per_month.times(growth.pow(month - 1)), 4);
    const churned = q(start.times(n.f.monthly_churn_rate), 4);
    const end = q(start.plus(nw).minus(churned), 4);
    const revenue = q(end.times(n.f.price_per_customer_monthly), 2);
    const variable = q(end.times(n.f.variable_cost_per_customer_monthly), 2);
    const contribution = revenue.minus(variable);
    let stepCost = ZERO; let units = ZERO;
    for (const st of n.steps) {
      const c = stepCount(end, st.every);
      units = units.plus(c);
      stepCost = stepCost.plus(c.times(st.cost));
    }
    stepCost = q(stepCost, 2);
    const fixed = q(n.f.fixed_costs_monthly, 2).plus(stepCost);
    const acquisition = q(nw.times(n.f.cac_per_new_customer), 2);
    const operating = contribution.minus(fixed);
    const net = operating.minus(acquisition);
    const cashStart = cash;
    cash = cash.plus(net);
    rows.push({ month, customers_start: start, new_customers: nw, churned_customers: churned, customers_end: end, revenue, variable_costs: variable, contribution, step_costs: stepCost, step_units: units, fixed_costs: fixed, acquisition_spend: acquisition, operating_result: operating, net_cash_flow: net, cash_start: cashStart, cash_end: cash });
    customers = end;
  }
  return rows;
}

export interface Breakpoint { month: number; customers: string; step_units: number; step_costs: string }
export interface ScenarioSummary {
  unit_contribution: string; contribution_margin: string | null; break_even_customers: number | null; break_even_note: string;
  break_even_month: number | null; cash_positive_month: number | null; cash_out_month: number | null;
  ltv: string | null; ltv_note: string; ltv_to_cac: string | null; runway_months: string | null; runway_state: "BURNING" | "NON_BURNING";
  ending_customers: string; ending_cash: string; total_revenue: string; total_net_cash_flow: string;
  scaling_breakpoints: Breakpoint[];
  usd: null | { rate_usd_to_local: string; direction: string; rate_date: string | null; source_id: string | null; final_month_revenue_usd: string; total_revenue_usd: string; ending_cash_usd: string };
}
export type RowOut = { month: number; step_units: number } & Record<Exclude<keyof Row, "month" | "step_units">, string>;
export interface SensitivityEntry { driver: string; low: { ending_cash: string; break_even_customers: number | null }; high: { ending_cash: string; break_even_customers: number | null }; ending_cash_swing: string; base_ending_cash: string }
export interface ScenarioResult { engine_version: string; currency: Currency; months: number; rows: RowOut[]; summary: ScenarioSummary; sensitivity?: SensitivityEntry[] }

function summary(n: Norm, rows: Row[]): ScenarioSummary {
  const price = n.f.price_per_customer_monthly, vc = n.f.variable_cost_per_customer_monthly, fixed = n.f.fixed_costs_monthly;
  const churn = n.f.monthly_churn_rate, cac = n.f.cac_per_new_customer;
  const unit = price.minus(vc);
  const margin = price.gt(0) ? unit.div(price) : null;
  const be = unit.gt(0) ? ceil(fixed.div(unit)) : null;
  let ltv: Dec | null = null;
  let ltvNote = "undefined: needs churn > 0 and positive contribution margin";
  if (margin && margin.gt(0) && churn.gt(0)) { ltv = price.times(margin).div(churn); ltvNote = "rough heuristic: ARPA x contribution margin / monthly churn; not financial advice"; }
  const ltvToCac = ltv && cac.gt(0) ? ltv.div(cac) : null;
  const burn = rows[0].net_cash_flow.neg();
  const runway = burn.gt(0) ? n.f.starting_cash.div(burn) : null;
  const bps: Breakpoint[] = [];
  let prev = ZERO;
  for (const r of rows) {
    if (r.step_units.gt(prev)) bps.push({ month: r.month, customers: s(r.customers_end, 4)!, step_units: r.step_units.toNumber(), step_costs: s(r.step_costs)! });
    prev = r.step_units;
  }
  const last = rows[rows.length - 1];
  const total = (k: keyof Row) => rows.reduce((a, r) => a.plus(r[k] as Dec), ZERO);
  const totRevenue = total("revenue");
  let usd: ScenarioSummary["usd"] = null;
  if (n.fxRate) {
    const rate = n.fxRate;
    usd = {
      rate_usd_to_local: plain(rate), direction: `1 USD = ${plain(rate)} ${n.currency}`, rate_date: n.fxDate, source_id: n.fxSource,
      final_month_revenue_usd: s(last.revenue.div(rate))!, total_revenue_usd: s(totRevenue.div(rate))!, ending_cash_usd: s(last.cash_end.div(rate))!,
    };
  }
  return {
    unit_contribution: s(unit)!, contribution_margin: s(margin, 4),
    break_even_customers: be ? be.toNumber() : null,
    break_even_note: be ? "base fixed costs only; capacity step costs excluded" : "undefined: price does not exceed variable cost per customer",
    break_even_month: rows.find((r) => r.operating_result.gte(0))?.month ?? null,
    cash_positive_month: rows.find((r) => r.net_cash_flow.gte(0))?.month ?? null,
    cash_out_month: rows.find((r) => r.cash_end.lt(0))?.month ?? null,
    ltv: s(ltv), ltv_note: ltvNote, ltv_to_cac: s(ltvToCac, 4),
    runway_months: s(runway, 1), runway_state: runway ? "BURNING" : "NON_BURNING",
    ending_customers: s(last.customers_end, 4)!, ending_cash: s(last.cash_end)!, total_revenue: s(totRevenue)!, total_net_cash_flow: s(total("net_cash_flow"))!,
    scaling_breakpoints: bps, usd,
  };
}

const QTY_KEYS = new Set(["customers_start", "new_customers", "churned_customers", "customers_end"]);
function rowOut(r: Row): RowOut {
  const out: Record<string, string | number> = { month: r.month };
  for (const [k, v] of Object.entries(r)) {
    if (k === "month") continue;
    if (k === "step_units") out[k] = (v as Dec).toNumber();
    else out[k] = s(v as Dec, QTY_KEYS.has(k) ? 4 : 2)!;
  }
  return out as RowOut;
}

function withFactor(raw: ScenarioInputs, field: (typeof SENSITIVITY_DRIVERS)[number], factor: string): ScenarioInputs {
  let v = new D(String(raw[field])).times(factor);
  if (field === "monthly_churn_rate") v = D.min(v, new D(1));
  return { ...raw, [field]: plain(v) };
}

/** One sensitivity entry: the driver at 80% and 120% with everything else fixed. */
export function sensitivityFor(raw: ScenarioInputs, driver: (typeof SENSITIVITY_DRIVERS)[number], baseEndingCash: string): SensitivityEntry {
  const low = runScenario(withFactor(raw, driver, "0.8"), { sensitivity: false }).summary;
  const high = runScenario(withFactor(raw, driver, "1.2"), { sensitivity: false }).summary;
  const swing = new D(high.ending_cash).minus(low.ending_cash).abs();
  return {
    driver,
    low: { ending_cash: low.ending_cash, break_even_customers: low.break_even_customers },
    high: { ending_cash: high.ending_cash, break_even_customers: high.break_even_customers },
    ending_cash_swing: s(swing)!, base_ending_cash: s(new D(baseEndingCash))!,
  };
}

export const sortSensitivity = (sens: SensitivityEntry[]) =>
  [...sens].sort((a, b) => { const c = new D(b.ending_cash_swing).cmp(a.ending_cash_swing); return c !== 0 ? c : a.driver < b.driver ? -1 : a.driver > b.driver ? 1 : 0; });

export function runScenario(raw: ScenarioInputs, opts: { sensitivity?: boolean } = {}): ScenarioResult {
  const n = normalizeInputs(raw);
  const rows = simulate(n);
  const result: ScenarioResult = { engine_version: ENGINE_VERSION, currency: n.currency, months: n.months, rows: rows.map(rowOut), summary: summary(n, rows) };
  if (opts.sensitivity ?? true) {
    result.sensitivity = sortSensitivity(SENSITIVITY_DRIVERS.map((driver) => sensitivityFor(raw, driver, result.summary.ending_cash)));
  }
  return result;
}

export type AssumptionDriver = (typeof SENSITIVITY_DRIVERS)[number];
type CashBoundaryPoint = { value: string; minimum_cash: string; month: number };
export interface AssumptionBreakpoint {
  driver: AssumptionDriver;
  baseline: CashBoundaryPoint;
  viable: CashBoundaryPoint | null;
  unviable: CashBoundaryPoint | null;
  relative_distance: string | null;
  status: "found" | "outside_range" | "search_limit";
  range: { min: string; max: string; increment: string };
}

const CASH_IN = "revenue";
const CASH_OUT = ["variable_costs", "fixed_costs", "acquisition_spend"] as const;

function minimumCash(rows: Row[]) {
  return rows.reduce((lowest, row) => row.cash_end.lt(lowest.cash_end) ? row : lowest);
}

export function assumptionBreakpoint(raw: ScenarioInputs, driver: AssumptionDriver): AssumptionBreakpoint {
  const n = normalizeInputs(raw);
  const current = n.f[driver];
  const step = new D(driver === "monthly_churn_rate" || driver === "new_customers_per_month" ? "0.0001" : "0.01");
  const max = driver === "monthly_churn_rate" ? new D(1) : D.max(current.times(4), driver === "new_customers_per_month" ? 100 : 10_000);
  // Anchor the grid on the actual input, including values with more digits than the search increment.
  const first = current.div(step).floor().neg();
  const last = max.minus(current).div(step).floor();
  const value = (tick: Dec) => current.plus(tick.times(step));
  const rows = simulate(n);
  const baselineViable = minimumCash(rows).cash_end.gte(0);
  const point = (tick: Dec, result: Row[]): CashBoundaryPoint => {
    const low = minimumCash(result);
    return { value: plain(value(tick)), minimum_cash: low.cash_end.toFixed(2), month: low.month };
  };
  const result: AssumptionBreakpoint = {
    driver, baseline: point(ZERO, rows), viable: null, unviable: null, relative_distance: null,
    status: "outside_range", range: { min: plain(value(first)), max: plain(value(last)), increment: plain(step) },
  };
  // Distinct adjacent grid points must be representable in the decimal context.
  if (max.div(step).gte("1e25") || current.plus(step).eq(current)) {
    return { ...result, status: "search_limit", range: { ...result.range, min: "0", max: plain(max) } };
  }

  const samples = new Map<string, Row[]>();
  function sample(tick: Dec): Row[] {
    const key = plain(tick);
    const cached = samples.get(key);
    if (cached) return cached;
    const changed = simulate({ ...n, f: { ...n.f, [driver]: value(tick) } });
    samples.set(key, changed);
    return changed;
  }

  // Revenue and each expense are monotone separately when only one input changes.
  // Bound every month's cash with their endpoint extrema. This can rule out
  // whole intervals even when demand or churn crosses a capacity cost step.
  function mayChange(a: Row[], b: Row[]): boolean {
    let balance = rows[0].cash_start;
    for (let i = 0; i < a.length; i++) {
      const income = baselineViable ? D.min(a[i][CASH_IN], b[i][CASH_IN]) : D.max(a[i][CASH_IN], b[i][CASH_IN]);
      balance = balance.plus(income);
      for (const field of CASH_OUT) {
        balance = balance.minus(baselineViable ? D.max(a[i][field], b[i][field]) : D.min(a[i][field], b[i][field]));
      }
      if (balance.lt(0)) return baselineViable;
    }
    return !baselineViable;
  }

  // Search nearest first. Undefined means the work limit prevented certifying
  // an interval, while null means the interval contains no change.
  function search(near: Dec, far: Dec): Dec | null | undefined {
    if (samples.size >= 192) return undefined;
    const a = sample(near);
    if (minimumCash(a).cash_end.gte(0) !== baselineViable) return near;
    if (near.eq(far) || !mayChange(a, sample(far))) return null;
    const direction = far.gt(near) ? 1 : -1;
    const mid = near.plus(far.minus(near).div(2).trunc());
    const closer = search(near, mid);
    return closer === null ? search(mid.plus(direction), far) : closer;
  }

  const lower = first.lt(0) ? search(new D(-1), first) : null;
  const limit = lower ? D.min(last, lower.abs()) : last;
  const upper = limit.gt(0) ? search(new D(1), limit) : null;
  if (lower === undefined || upper === undefined) return { ...result, status: "search_limit" };
  const boundary = lower && (!upper || lower.abs().lte(upper)) ? lower : upper;
  if (!boundary) return result;

  const changed = point(boundary, sample(boundary));
  const adjacentTick = boundary.isNeg() ? boundary.plus(1) : boundary.minus(1);
  const adjacent = point(adjacentTick, adjacentTick.isZero() ? rows : sample(adjacentTick));
  return {
    ...result, status: "found",
    viable: baselineViable ? adjacent : changed,
    unviable: baselineViable ? changed : adjacent,
    relative_distance: current.isZero() ? null : boundary.abs().times(step).div(current).toFixed(8),
  };
}

export function sortAssumptionBreakpoints(entries: AssumptionBreakpoint[]): AssumptionBreakpoint[] {
  return [...entries].sort((a, b) => {
    if (a.relative_distance !== null && b.relative_distance !== null) {
      return new D(a.relative_distance).cmp(b.relative_distance);
    }
    if (a.relative_distance !== null) return -1;
    if (b.relative_distance !== null) return 1;
    return Number(b.status === "found") - Number(a.status === "found");
  });
}

export function assumptionBreakpoints(raw: ScenarioInputs): AssumptionBreakpoint[] {
  return sortAssumptionBreakpoints(SENSITIVITY_DRIVERS.map((driver) => assumptionBreakpoint(raw, driver)));
}
