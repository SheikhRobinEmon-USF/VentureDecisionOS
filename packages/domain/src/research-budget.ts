/**
 * Cross-venture research budget planner. TypeScript twin of
 * apps/api/src/venture_os/services/research_budget.py; tests/parity keeps both identical.
 *
 * Exhaustive search over at most 15 eligible tests: the result is the best feasible set under the
 * user's own information-value scores, never a calibrated return. One currency, no FX conversion.
 */
import type { Venture } from "./types";
import type { EvidenceFreshnessReport } from "./evidence-freshness";

export const PLANNER_VERSION = "research-budget-1.0.0";
export const MAX_VENTURES = 5;
export const MAX_ELIGIBLE = 15;
export const MAX_CANDIDATES = 40;
export const BUDGET_CURRENCIES = ["USD", "BDT"] as const;
const SUPPORTED = ["VERIFIED", "ESTIMATED"];
const AMOUNT = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;

export class BudgetError extends Error {}

export interface CandidateTest {
  id: string; venture_id: string; claim_id: string; title: string;
  cost: string; effort_hours: string; value_score: string; experiment_id?: string | null;
}
export interface BudgetRequest {
  budget: { currency: string; cost_limit: string; effort_hours_limit: string };
  venture_ids: string[];
  candidates: CandidateTest[];
}
export interface PlannerClaim { id: string; text: string; state: string; critical: boolean; material: boolean; evidence_ids: string[] }
export interface PlannerVenture { name: string; claims: PlannerClaim[]; expired_claim_ids: string[]; latest_decision_id: string | null }
export type PlannerContext = Record<string, PlannerVenture>;

export type TestCode = "SELECTED" | "INVALID" | "ASSUMPTION_SUPPORTED" | "EXCEEDS_LIMIT_ALONE" | "DUPLICATE_ASSUMPTION" | "NOT_IN_BEST_COMBINATION";
export interface PlannedTest {
  id: string; venture_id: string | null; venture_name: string | null; claim_id: string | null; claim_text: string | null; claim_state: string | null;
  critical: boolean; evidence_ids: string[]; experiment_id: string | null; title: string;
  cost: string | null; effort_hours: string | null; value_score: string | null; code: TestCode; reasons: string[];
}
export interface BudgetPlan {
  planner_version: string; method: "exhaustive"; currency: string; venture_ids: string[];
  limits: { cost: string; effort_hours: string };
  totals: { cost: string; effort_hours: string; value_score: string; ventures_covered: number };
  remaining: { cost: string; effort_hours: string };
  selected: PlannedTest[]; excluded: PlannedTest[];
  coverage: { key_assumptions: number; covered: number; ratio: string | null; items: { venture_id: string; venture_name: string; claim_id: string; text: string; covered_by: string | null }[] };
  per_venture: { venture_id: string; venture_name: string; selected: number; cost: string; effort_hours: string; value_score: string; latest_decision_id: string | null }[];
  combinations: { eligible_tests: number; feasible_evaluated: number; searched: number };
  tie_break: string[]; note: string;
}

function hundredths(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (!AMOUNT.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  return Number(whole) * 100 + Number((frac + "00").slice(0, 2));
}
const fmt = (u: number) => `${Math.floor(u / 100)}.${String(u % 100).padStart(2, "0")}`;
const keyOf = (c: { venture_id: string | null; claim_id: string | null }) => `${c.venture_id}::${c.claim_id}`;
function ratio(part: number, whole: number): string {
  const q = Math.floor((part * 10000) / whole);
  return `${Math.floor(q / 10000)}.${String(q % 10000).padStart(4, "0")}`;
}
const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

interface Limits { currency: string; cost: number; effort: number; scope: string[] }

export function validateBudgetRequest(request: BudgetRequest): { limits: Limits; candidates: CandidateTest[] } {
  const b = request.budget ?? ({} as BudgetRequest["budget"]);
  if (!BUDGET_CURRENCIES.includes(b.currency as (typeof BUDGET_CURRENCIES)[number])) throw new BudgetError(`budget currency must be one of ['USD', 'BDT']; costs are not converted`);
  const cost = hundredths(b.cost_limit), effort = hundredths(b.effort_hours_limit);
  if (cost === null) throw new BudgetError("cost limit must be a non-negative amount with at most 2 decimals");
  if (effort === null) throw new BudgetError("effort limit must be a non-negative number of hours with at most 2 decimals");
  const candidates = request.candidates;
  if (!Array.isArray(candidates)) throw new BudgetError("candidates must be a list");
  if (candidates.length > MAX_CANDIDATES) throw new BudgetError(`at most ${MAX_CANDIDATES} candidate tests per plan`);
  const ids = candidates.map((c) => c.id);
  if (ids.some((i) => typeof i !== "string" || !i.trim())) throw new BudgetError("every candidate test needs an id");
  if (new Set(ids).size !== ids.length) throw new BudgetError("candidate test ids must be unique");
  const scope = request.venture_ids;
  if (!Array.isArray(scope) || !scope.length || scope.some((v) => typeof v !== "string")) throw new BudgetError("select at least one venture");
  if (new Set(scope).size !== scope.length) throw new BudgetError("venture ids must be unique");
  if (scope.length > MAX_VENTURES) throw new BudgetError(`select at most ${MAX_VENTURES} ventures`);
  return { limits: { currency: b.currency, cost, effort, scope: [...scope].sort(cmpStr) }, candidates };
}

type Row = PlannedTest & { units?: [number, number, number] };

function classify(c: CandidateTest, ctx: PlannerContext, limits: Limits): Row {
  const inScope = limits.scope.includes(c.venture_id);
  const venture = inScope ? ctx[c.venture_id ?? ""] : undefined;
  const reasons: string[] = [];
  const cost = hundredths(c.cost), effort = hundredths(c.effort_hours), score = hundredths(c.value_score);
  if (cost === null) reasons.push("cost must be a non-negative amount with at most 2 decimals");
  if (effort === null) reasons.push("effort must be a non-negative number of hours with at most 2 decimals");
  if (score === null || score > 10000) reasons.push("value score must be between 0 and 100 with at most 2 decimals");
  let claim: PlannerClaim | undefined;
  if (!inScope) reasons.push("venture is not one of the ventures selected for this plan");
  else if (!venture) reasons.push("venture not found");
  else {
    claim = venture.claims.find((x) => x.id === c.claim_id);
    if (!claim) reasons.push("assumption (claim) not found in this venture");
  }
  const base: Row = {
    id: c.id, venture_id: c.venture_id ?? null, venture_name: venture ? venture.name : null, claim_id: c.claim_id ?? null,
    claim_text: claim ? claim.text : null, claim_state: claim ? claim.state : null, critical: Boolean(claim?.critical),
    evidence_ids: claim ? [...(claim.evidence_ids ?? [])].sort(cmpStr) : [], experiment_id: c.experiment_id || null,
    title: (c.title ?? "").trim() || "Untitled test",
    cost: cost !== null ? fmt(cost) : null, effort_hours: effort !== null ? fmt(effort) : null, value_score: score !== null ? fmt(score) : null,
    code: "INVALID", reasons: [],
  };
  if (reasons.length) return { ...base, code: "INVALID", reasons };
  const expired = (venture!.expired_claim_ids ?? []).includes(claim!.id);
  if (SUPPORTED.includes(claim!.state) && !expired) return { ...base, code: "ASSUMPTION_SUPPORTED", reasons: [`claim is ${claim!.state} with current evidence; no validation test is needed`] };
  if (cost! > limits.cost || effort! > limits.effort) {
    const over: string[] = [];
    if (cost! > limits.cost) over.push(`cost ${fmt(cost!)} exceeds the ${fmt(limits.cost)} limit on its own`);
    if (effort! > limits.effort) over.push(`effort ${fmt(effort!)} h exceeds the ${fmt(limits.effort)} h limit on its own`);
    return { ...base, code: "EXCEEDS_LIMIT_ALONE", reasons: over, units: [cost!, effort!, score!] };
  }
  return { ...base, code: "SELECTED", reasons: expired ? ["revalidation: supporting evidence has expired"] : [], units: [cost!, effort!, score!] };
}

type Rank = [number, number, number, number, string[]];
function better(a: Rank, b: Rank | null): boolean {
  if (!b) return true;
  if (a[0] !== b[0]) return a[0] > b[0];
  if (a[1] !== b[1]) return a[1] < b[1];
  if (a[2] !== b[2]) return a[2] < b[2];
  if (a[3] !== b[3]) return a[3] > b[3];
  for (let i = 0; i < Math.min(a[4].length, b[4].length); i++) if (a[4][i] !== b[4][i]) return a[4][i] < b[4][i];
  return a[4].length < b[4].length;
}

export function planResearchBudget(request: BudgetRequest, ctx: PlannerContext): BudgetPlan {
  const { limits, candidates } = validateBudgetRequest(request);
  const missing = limits.scope.filter((v) => !(v in ctx));
  if (missing.length) throw new BudgetError(`unknown venture: ${missing.join(", ")}`);
  const rows = [...candidates].sort((a, b) => cmpStr(a.id, b.id)).map((c) => classify(c, ctx, limits));
  // "SELECTED" from classify marks an eligible test; the search decides which ones are actually chosen.
  const eligible = rows.filter((r) => r.code === "SELECTED" && r.units);
  if (eligible.length > MAX_ELIGIBLE) throw new BudgetError(`at most ${MAX_ELIGIBLE} eligible tests can be compared exhaustively; remove some candidates`);
  const n = eligible.length;
  const keys = eligible.map(keyOf);
  let best: Rank | null = null;
  let bestMask = 0;
  let evaluated = 0;
  for (let mask = 0; mask < 1 << n; mask++) {
    let cost = 0, effort = 0, score = 0, ok = true;
    const seen = new Set<string>(), ventures = new Set<string>();
    for (let i = 0; i < n; i++) {
      if ((mask >> i) & 1) {
        if (seen.has(keys[i])) { ok = false; break; }
        seen.add(keys[i]);
        const [c, e, s] = eligible[i].units!;
        cost += c; effort += e; score += s;
        ventures.add(eligible[i].venture_id!);
      }
    }
    if (!ok || cost > limits.cost || effort > limits.effort) continue;
    evaluated++;
    const ids = eligible.filter((_, i) => (mask >> i) & 1).map((r) => r.id);
    const cand: Rank = [score, cost, effort, ventures.size, ids];
    if (better(cand, best)) { best = cand; bestMask = mask; }
  }
  const b = best!;
  const chosen = new Set(eligible.filter((_, i) => (bestMask >> i) & 1).map((r) => r.id));
  const chosenKeys = new Set(eligible.filter((r) => chosen.has(r.id)).map(keyOf));
  const selected: PlannedTest[] = [], excluded: PlannedTest[] = [];
  for (const row of rows) {
    const { units, ...r } = row;
    if (chosen.has(r.id)) { selected.push({ ...r, code: "SELECTED" }); continue; }
    if (r.code === "SELECTED" && units) {
      if (chosenKeys.has(keyOf(r))) {
        const other = eligible.find((x) => chosen.has(x.id) && keyOf(x) === keyOf(r))!.id;
        excluded.push({ ...r, code: "DUPLICATE_ASSUMPTION", reasons: [`assumption already covered by selected test ${other}`] });
      } else {
        const needCost = Math.max(0, b[1] + units[0] - limits.cost), needEffort = Math.max(0, b[2] + units[1] - limits.effort);
        const gap: string[] = [];
        if (needCost) gap.push(`${fmt(needCost)} ${limits.currency} more budget`);
        if (needEffort) gap.push(`${fmt(needEffort)} more hours`);
        excluded.push({ ...r, code: "NOT_IN_BEST_COMBINATION", reasons: [gap.length ? `adding it to the selection would need ${gap.join(" and ")}` : "a higher-scoring combination uses the same resources"] });
      }
      continue;
    }
    excluded.push(r);
  }
  const items: BudgetPlan["coverage"]["items"] = [];
  for (const vid of limits.scope) {
    const v = ctx[vid];
    const expired = new Set(v.expired_claim_ids ?? []);
    for (const cl of v.claims) {
      const uncertain = !SUPPORTED.includes(cl.state) || expired.has(cl.id);
      if (cl.material && cl.critical && uncertain) items.push({ venture_id: vid, venture_name: v.name, claim_id: cl.id, text: cl.text, covered_by: null });
    }
  }
  for (const s of selected) {
    const item = items.find((x) => keyOf(x) === keyOf(s));
    if (item) item.covered_by = s.id;
  }
  const covered = items.filter((x) => x.covered_by).length;
  const sum = (list: PlannedTest[], k: "cost" | "effort_hours" | "value_score") => fmt(list.reduce((a, s) => a + (hundredths(s[k]) ?? 0), 0));
  return {
    planner_version: PLANNER_VERSION, method: "exhaustive", currency: limits.currency, venture_ids: limits.scope,
    limits: { cost: fmt(limits.cost), effort_hours: fmt(limits.effort) },
    totals: { cost: fmt(b[1]), effort_hours: fmt(b[2]), value_score: fmt(b[0]), ventures_covered: b[3] },
    remaining: { cost: fmt(limits.cost - b[1]), effort_hours: fmt(limits.effort - b[2]) },
    selected, excluded,
    coverage: { key_assumptions: items.length, covered, ratio: items.length ? ratio(covered, items.length) : null, items },
    per_venture: limits.scope.map((vid) => {
      const mine = selected.filter((s) => s.venture_id === vid);
      return { venture_id: vid, venture_name: ctx[vid].name, selected: mine.length, cost: sum(mine, "cost"), effort_hours: sum(mine, "effort_hours"), value_score: sum(mine, "value_score"), latest_decision_id: ctx[vid].latest_decision_id ?? null };
    }),
    combinations: { eligible_tests: n, feasible_evaluated: evaluated, searched: 1 << n },
    tie_break: ["higher total score", "lower total cost", "lower total effort", "more ventures covered", "alphabetical test ids"],
    note: "Value scores are user-supplied relative priorities, not calibrated returns or success probabilities.",
  };
}

/** Reduce venture records to what the planner needs. Expired evidence comes from the freshness report. */
export function buildPlannerContext(ventures: Venture[], freshness: Record<string, EvidenceFreshnessReport | undefined>, latestDecisions: Record<string, string | null>): PlannerContext {
  const out: PlannerContext = {};
  for (const v of ventures) {
    const expired = [...new Set((freshness[v.id]?.rows ?? []).filter((r) => r.status === "EXPIRED").flatMap((r) => r.claim_ids))].sort(cmpStr);
    out[v.id] = {
      name: v.name,
      claims: v.claims.map((c) => ({ id: c.id, text: c.text, state: c.state, critical: Boolean(c.critical), material: Boolean(c.material), evidence_ids: c.evidence_ids ?? [] })),
      expired_claim_ids: expired,
      latest_decision_id: latestDecisions[v.id] ?? null,
    };
  }
  return out;
}
