/**
 * Customer concentration risk. TypeScript twin of apps/api/src/venture_os/services/concentration.py.
 * Golden fixtures keep both identical. Change both or neither.
 *
 * Each entry's share of the entered revenue mix is applied to the scenario's modeled revenue. Losing an
 * entry from month M removes that share of revenue and variable cost from month M on; fixed, step and
 * acquisition costs are unchanged. The base scenario is never modified.
 */
import { D, type Dec, s } from "./decimal";
import { runScenario, ScenarioError, type Currency, type RowOut, type ScenarioInputs } from "./economics";

export const CONCENTRATION_VERSION = "concentration-1.0.0";
export const MAX_ACCOUNTS = 25;
const MODERATE_AT = new D("0.10");
const HIGH_AT = new D("0.25");
const ZERO = new D(0);

export class ConcentrationError extends Error {}

export type AccountKind = "CUSTOMER" | "SEGMENT";
export interface RevenueAccount { id: string; name: string; kind?: AccountKind; monthly_revenue: string }
export interface ConcentrationRequest { scenario: ScenarioInputs; accounts: RevenueAccount[]; loss?: { account_ids?: string[]; month?: number } | null }

export interface Outlook {
  ending_cash: string; lowest_cash: string; lowest_cash_month: number; cash_out_month: number | null;
  break_even_month: number | null; total_revenue: string; total_net_cash_flow: string;
}
export interface SingleLoss { id: string; name: string; share: string; lost_revenue: string; ending_cash_after: string; ending_cash_change: string; cash_out_month: number | null }
export interface LossRow { month: number; revenue_base: string; revenue_after: string; lost_revenue: string; cash_end_base: string; cash_end_after: string }
export interface ConcentrationResult {
  version: string; currency: Currency; months: number; loss_month: number; total_monthly_revenue: string;
  accounts: { id: string; name: string; kind: AccountKind; monthly_revenue: string; share: string; rank: number }[];
  concentration: { largest: { id: string; name: string; share: string }; top3_share: string; hhi: string; accounts_for_half: number; level: "LOW" | "MODERATE" | "HIGH" };
  base: Outlook;
  single_loss: SingleLoss[];
  loss: null | { account_ids: string[]; month: number; lost_share: string; lost_revenue: string; ending_cash_change: string; after: Outlook; rows: LossRow[] };
  note: string;
}

const decimals = (d: Dec) => Math.max(0, d.decimalPlaces());

function amount(v: unknown, field: string): Dec {
  if (typeof v !== "string" || !v.trim()) throw new ConcentrationError(`${field} must be a decimal string`);
  let d: Dec;
  try { d = new D(v.trim()); } catch { throw new ConcentrationError(`${field} is not a number`); }
  if (!d.isFinite() || d.lt(0)) throw new ConcentrationError(`${field} must be zero or more`);
  if (decimals(d) > 2) throw new ConcentrationError(`${field} has more than 2 decimal places`);
  return d;
}

type PathRow = { month: number; revenue: string; lost_revenue: string; variable_costs: string; operating_result: string; net_cash_flow: string; cash_end: string };

function outlook(rows: { month: number; cash_end: string; operating_result: string; revenue: string; net_cash_flow: string }[]): Outlook {
  let low = rows[0];
  for (const r of rows) if (new D(r.cash_end).lt(low.cash_end)) low = r;
  const sum = (k: "revenue" | "net_cash_flow") => rows.reduce((a, r) => a.plus(r[k]), ZERO);
  return {
    ending_cash: rows[rows.length - 1].cash_end,
    lowest_cash: low.cash_end,
    lowest_cash_month: low.month,
    cash_out_month: rows.find((r) => new D(r.cash_end).lt(0))?.month ?? null,
    break_even_month: rows.find((r) => new D(r.operating_result).gte(0))?.month ?? null,
    total_revenue: s(sum("revenue"))!,
    total_net_cash_flow: s(sum("net_cash_flow"))!,
  };
}

function applyLoss(base: RowOut[], startingCash: Dec, share: Dec, month: number): PathRow[] {
  let cash = startingCash.toDecimalPlaces(2, D.ROUND_HALF_EVEN);
  return base.map((r) => {
    const on = r.month >= month;
    const lostRev = on ? new D(r.revenue).times(share).toDecimalPlaces(2, D.ROUND_HALF_EVEN) : ZERO;
    const lostVar = on ? new D(r.variable_costs).times(share).toDecimalPlaces(2, D.ROUND_HALF_EVEN) : ZERO;
    const revenue = new D(r.revenue).minus(lostRev);
    const variable = new D(r.variable_costs).minus(lostVar);
    const operating = revenue.minus(variable).minus(r.fixed_costs);
    const net = operating.minus(r.acquisition_spend);
    cash = cash.plus(net);
    return { month: r.month, revenue: s(revenue)!, lost_revenue: s(lostRev)!, variable_costs: s(variable)!, operating_result: s(operating)!, net_cash_flow: s(net)!, cash_end: s(cash)! };
  });
}

export function analyzeConcentration(request: ConcentrationRequest): ConcentrationResult {
  const list = request.accounts;
  if (!Array.isArray(list) || !list.length) throw new ConcentrationError("add at least one customer or segment");
  if (list.length > MAX_ACCOUNTS) throw new ConcentrationError(`at most ${MAX_ACCOUNTS} customers or segments`);
  const seen = new Set<string>();
  const accounts = list.map((a, i) => {
    const id = String(a.id ?? "").trim();
    const name = String(a.name ?? "").trim();
    if (!id) throw new ConcentrationError(`accounts[${i}] needs an id`);
    if (seen.has(id)) throw new ConcentrationError(`duplicate account id ${id}`);
    seen.add(id);
    if (!name) throw new ConcentrationError(`${id} needs a name`);
    const kind = a.kind ?? "CUSTOMER";
    if (kind !== "CUSTOMER" && kind !== "SEGMENT") throw new ConcentrationError(`${id} kind must be CUSTOMER or SEGMENT`);
    return { id, name, kind, amount: amount(a.monthly_revenue, `${id} monthly revenue`) };
  });
  const total = accounts.reduce((a, x) => a.plus(x.amount), ZERO);
  if (total.lte(0)) throw new ConcentrationError("total monthly revenue must be greater than zero");
  const lost = [...(request.loss?.account_ids ?? [])];
  if (new Set(lost).size !== lost.length) throw new ConcentrationError("a lost account is listed twice");
  for (const id of lost) if (!seen.has(id)) throw new ConcentrationError(`unknown account ${id} in loss`);
  const month = request.loss?.month ?? 1;
  if (!Number.isInteger(month)) throw new ConcentrationError("loss month must be a whole number");

  let run;
  try { run = runScenario(request.scenario, { sensitivity: false }); } catch (e) {
    if (e instanceof ScenarioError) throw new ConcentrationError(`scenario: ${e.message}`);
    throw e;
  }
  if (month < 1 || month > run.months) throw new ConcentrationError(`loss month must be between 1 and ${run.months}`);
  const rows = run.rows;
  const startingCash = new D(String(request.scenario.starting_cash));

  const ranked = [...accounts].sort((a, b) => { const c = b.amount.cmp(a.amount); return c !== 0 ? c : a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
  const shares = new Map(accounts.map((a) => [a.id, a.amount.div(total)]));
  const share = (id: string) => shares.get(id)!;
  const largest = ranked[0];
  const top3 = ranked.slice(0, 3).reduce((a, x) => a.plus(share(x.id)), ZERO);
  const hhi = accounts.reduce((a, x) => a.plus(share(x.id).times(share(x.id))), ZERO).times(10000);
  let running = ZERO, half = 0;
  for (const a of ranked) { running = running.plus(share(a.id)); half += 1; if (running.times(2).gte(1)) break; }
  const ls = share(largest.id);
  const level = ls.gte(HIGH_AT) ? "HIGH" : ls.gte(MODERATE_AT) ? "MODERATE" : "LOW";
  const base = outlook(rows);

  const lossOf = (ids: string[]) => {
    const sh = ids.reduce((a, i) => a.plus(share(i)), ZERO);
    const after = applyLoss(rows, startingCash, sh, month);
    const out = outlook(after);
    return { sh, after, out, lost_revenue: s(after.reduce((a, r) => a.plus(r.lost_revenue), ZERO))!, ending_cash_change: s(new D(out.ending_cash).minus(base.ending_cash))! };
  };

  const single: SingleLoss[] = ranked.map((a) => {
    const r = lossOf([a.id]);
    return { id: a.id, name: a.name, share: s(r.sh, 4)!, lost_revenue: r.lost_revenue, ending_cash_after: r.out.ending_cash, ending_cash_change: r.ending_cash_change, cash_out_month: r.out.cash_out_month };
  });
  single.sort((a, b) => { const c = new D(a.ending_cash_change).cmp(b.ending_cash_change); return c !== 0 ? c : a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });

  let combined: ConcentrationResult["loss"] = null;
  if (lost.length) {
    const r = lossOf(lost);
    const order = ranked.map((a) => a.id);
    combined = {
      account_ids: [...lost].sort((a, b) => order.indexOf(a) - order.indexOf(b)),
      month, lost_share: s(r.sh, 4)!, lost_revenue: r.lost_revenue, ending_cash_change: r.ending_cash_change, after: r.out,
      rows: rows.map((b, i) => ({ month: b.month, revenue_base: b.revenue, revenue_after: r.after[i].revenue, lost_revenue: r.after[i].lost_revenue, cash_end_base: b.cash_end, cash_end_after: r.after[i].cash_end })),
    };
  }

  return {
    version: CONCENTRATION_VERSION, currency: run.currency, months: run.months, loss_month: month, total_monthly_revenue: s(total)!,
    accounts: ranked.map((a, i) => ({ id: a.id, name: a.name, kind: a.kind, monthly_revenue: s(a.amount)!, share: s(share(a.id), 4)!, rank: i + 1 })),
    concentration: { largest: { id: largest.id, name: largest.name, share: s(ls, 4)! }, top3_share: s(top3, 4)!, hhi: s(hhi)!, accounts_for_half: half, level },
    base, single_loss: single, loss: combined,
    note: "Shares of the entered revenue mix are applied to modeled revenue. Fixed, step and acquisition costs are unchanged.",
  };
}
