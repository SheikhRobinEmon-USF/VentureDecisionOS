/** Mirror of venture_os.services.decision. Weights are explainable policy, not calibrated probabilities. */
import { D, type Dec, q } from "./decimal";
import type { Claim, Experiment, Flag, RubricAnswer } from "./types";
import type { AgreementMetrics } from "./review";
import type { ScenarioSummary } from "./economics";

export const RUBRIC_VERSION = "readiness-1.0.0";
export const CONFIDENCE_VERSION = "confidence-1.0.0";
export const DECISION_VERSION = "gate-1.0.0";
export const DIMENSIONS: [string, string, number][] = [
  ["problem_evidence", "Problem evidence", 20],
  ["demand_affordability", "Customer demand / affordability evidence", 20],
  ["market_quality", "Addressable market quality", 15],
  ["differentiation", "Competitive differentiation", 10],
  ["unit_economics", "Unit economics / financial feasibility", 20],
  ["execution", "Execution capability", 10],
  ["regulatory", "Regulatory / operating feasibility", 5],
];
export const DEFAULT_COVERAGE_THRESHOLD = "0.60";
const SUPPORTING = ["VERIFIED", "ESTIMATED"];
export const DECISIONS = ["BUILD", "EXPERIMENT", "PIVOT", "STOP", "INSUFFICIENT_EVIDENCE"] as const;
const FACTORS: [string, string][] = [["reliability", "0.25"], ["recency", "0.15"], ["geographic_relevance", "0.15"], ["directness", "0.20"], ["contradiction_handling", "0.10"], ["coverage", "0.15"]];
const RELIABILITY: Record<string, string> = { OFFICIAL_STATISTIC: "1", OBSERVED: "1", DOCUMENTED_FACT: "0.75", DERIVED_ESTIMATE: "0.5" };
const DIRECTNESS: Record<string, string> = { OBSERVED: "1", OFFICIAL_STATISTIC: "0.5", DOCUMENTED_FACT: "0.6", DERIVED_ESTIMATE: "0.4" };

const fx = (x: Dec, dp: number) => q(x, dp).toFixed(dp);

export interface ReadinessDimension { key: string; label: string; weight: number; level: number | null; evidence_ids: string[]; supporting_evidence_ids: string[]; adequate: boolean; points: string | null; limitations: string }
export interface Readiness { rubric_version: string; dimensions: ReadinessDimension[]; coverage: string; coverage_threshold: string; scorable: boolean; score: string | null; max_points_covered: number; display: string }

export function scoreReadiness(answers: Record<string, RubricAnswer>, claims: Record<string, Pick<Claim, "state">>, threshold = DEFAULT_COVERAGE_THRESHOLD): Readiness {
  let covered = 0; let score = new D(0);
  const dims = DIMENSIONS.map(([key, label, weight]) => {
    const a = answers[key] ?? { level: null, evidence_ids: [] };
    const level = a.level ?? null;
    const ev = (a.evidence_ids ?? []).filter((e) => e in claims);
    const supporting = ev.filter((e) => SUPPORTING.includes(claims[e].state));
    const adequate = level !== null && level >= 0 && level <= 4 && supporting.length > 0;
    let points: Dec | null = null;
    if (adequate) { covered += weight; points = q(new D(weight).times(level!).div(4), 2); score = score.plus(points); }
    return { key, label, weight, level, evidence_ids: ev, supporting_evidence_ids: supporting, adequate, points: points ? points.toFixed(2) : null, limitations: a.limitations || (!adequate ? "no verified or estimated supporting evidence" : "") };
  });
  const coverage = q(new D(covered).div(100), 4);
  const scorable = coverage.gte(threshold);
  return {
    rubric_version: RUBRIC_VERSION, dimensions: dims, coverage: coverage.toFixed(4), coverage_threshold: threshold, scorable,
    score: scorable ? fx(score, 2) : null, max_points_covered: covered, display: scorable ? `${fx(score, 2)} of ${covered} covered points` : "Not scorable",
  };
}

export interface Confidence { version: string; level: "HIGH" | "MEDIUM" | "LOW" | "UNKNOWN"; value: string | null; factors: { key: string; weight: string; value: string }[]; note: string }

export function evidenceConfidence(claims: Claim[], geographies: string[], asOfYear: number): Confidence {
  const material = claims.filter((c) => c.material);
  if (!material.length) return { version: CONFIDENCE_VERSION, level: "UNKNOWN", value: null, factors: [], note: "no material claims" };
  const supported = material.filter((c) => SUPPORTING.includes(c.state));
  if (!supported.length) return { version: CONFIDENCE_VERSION, level: "UNKNOWN", value: null, factors: [], note: "no material claim is verified or estimated" };
  const n = new D(supported.length);
  const avg = (fn: (c: Claim) => string | Dec) => supported.reduce((a, c) => a.plus(fn(c)), new D(0)).div(n);
  const recency = (c: Claim): Dec => {
    const y = Number.parseInt(String(c.period ?? "").slice(0, 4), 10);
    if (!/^\d{4}/.test(String(c.period ?? ""))) return new D("0.3");
    const age = Math.max(0, asOfYear - y);
    return D.max(new D(0), new D(1).minus(new D(age).times("0.2")));
  };
  const contradicted = material.filter((c) => c.state === "CONTRADICTED");
  const values: Record<string, Dec> = {
    reliability: avg((c) => RELIABILITY[c.kind] ?? "0.3"),
    recency: avg(recency),
    geographic_relevance: avg((c) => (geographies.includes(c.geography ?? "") ? "1" : "0.4")),
    directness: avg((c) => DIRECTNESS[c.kind] ?? "0.3"),
    contradiction_handling: new D(1).minus(new D(contradicted.length).div(material.length)),
    coverage: new D(supported.length).div(material.length),
  };
  const total = q(FACTORS.reduce((a, [k, w]) => a.plus(values[k].times(w)), new D(0)), 4);
  const level = total.gte("0.75") ? "HIGH" : total.gte("0.5") ? "MEDIUM" : "LOW";
  return {
    version: CONFIDENCE_VERSION, level, value: total.toFixed(4),
    factors: FACTORS.map(([k, w]) => ({ key: k, weight: w, value: fx(values[k], 4) })),
    note: "illustrative policy weights; not an empirically calibrated probability",
  };
}

export interface DecisionReason { code: string; text: string; refs: (string | undefined)[] }
export interface DecisionResult {
  decision_version: string; recommendation: (typeof DECISIONS)[number]; hold: boolean; reasons: DecisionReason[]; critical_flags: Flag[];
  next_experiment: { id: string; title: string; waiting_on: string[] } | null; model_prose_used: false; success_probability: null;
}
export interface DecisionInputs {
  claims: Claim[]; readiness: Readiness; confidence: Confidence; review: AgreementMetrics | null; economics: { summary: ScenarioSummary } | null;
  experiments: Experiment[]; flags: Flag[]; stage_threshold?: string;
}

export function decide(i: DecisionInputs): DecisionResult {
  const reasons: DecisionReason[] = [];
  const material = i.claims.filter((c) => c.material);
  const criticalFlags = (i.flags ?? []).filter((f) => f.critical && !f.resolved);
  for (const f of criticalFlags) reasons.push({ code: "CRITICAL_FLAG", text: f.text, refs: f.refs ?? [] });
  const threshold = new D(i.stage_threshold ?? "70");
  const review = i.review;
  const econ = i.economics?.summary;
  const legal = criticalFlags.filter((f) => ["legal", "safety", "prohibited"].includes(f.category));
  const viable = i.experiments.some((e) => ["PLANNED", "RUNNING"].includes(e.status) && e.success_gate);
  const gaps = material.filter((c) => c.state === "MISSING" || c.state === "UNVERIFIED");
  const fatal = material.filter((c) => c.state === "CONTRADICTED" && c.critical);
  const hyps = material.filter((c) => c.state === "HYPOTHESIS");
  const unit = econ?.unit_contribution != null ? new D(econ.unit_contribution) : null;
  let decision: DecisionResult["recommendation"]; let hold = false;
  if (legal.length) {
    hold = true; decision = "INSUFFICIENT_EVIDENCE";
    reasons.push({ code: "HOLD_LEGAL_SAFETY", text: "Critical legal or safety issue unresolved. This is not legal advice; seek qualified review.", refs: legal.map((f) => f.id) });
  } else if (!i.readiness.scorable || (gaps.length && gaps.some((c) => c.critical))) {
    decision = viable ? "EXPERIMENT" : "INSUFFICIENT_EVIDENCE";
    reasons.push({ code: "MATERIAL_GAPS", text: `${gaps.length} material claims are missing or unverified; readiness coverage ${i.readiness.coverage}.`, refs: gaps.map((c) => c.id) });
  } else if (fatal.length) {
    decision = "STOP"; reasons.push({ code: "FATAL_CONTRADICTION", text: "A critical material claim is contradicted by verified evidence.", refs: fatal.map((c) => c.id) });
  } else if (unit && unit.lte(0)) {
    decision = "PIVOT"; reasons.push({ code: "NEGATIVE_UNIT_ECONOMICS", text: "Price does not exceed variable cost per customer under the stated model.", refs: [] });
  } else if (hyps.length) {
    decision = "EXPERIMENT"; reasons.push({ code: "OPEN_ASSUMPTIONS", text: `${hyps.length} material claims are still hypotheses.`, refs: hyps.map((c) => c.id) });
  } else {
    const blockers: string[] = [];
    if (i.readiness.score == null || new D(i.readiness.score).lt(threshold)) blockers.push(`readiness below stage threshold ${threshold.toFixed()}`);
    if (i.confidence.level === "LOW" || i.confidence.level === "UNKNOWN") blockers.push(`evidence confidence is ${i.confidence.level}`);
    if (review?.critical_unresolved?.length) blockers.push("critical reviewer dissent unresolved");
    if (review?.status !== "ALIGNED") blockers.push(`review status is ${review?.status || "NOT_RUN"}`);
    if (!i.experiments.some((e) => e.status === "SUCCEEDED" && e.outcome_status === "CONFIRMED")) blockers.push("no experiment with a confirmed successful outcome");
    if (criticalFlags.length) blockers.push("critical flags unresolved");
    if (blockers.length) { decision = "EXPERIMENT"; reasons.push({ code: "BUILD_CRITERIA_UNMET", text: blockers.join("; "), refs: [] }); }
    else { decision = "BUILD"; reasons.push({ code: "BUILD_CRITERIA_MET", text: "Stage criteria and evidence thresholds satisfied.", refs: [] }); }
  }
  if (decision === "BUILD" && review?.critical_unresolved?.length) decision = "EXPERIMENT";
  if (review?.critical_unresolved?.length) reasons.push({ code: "CRITICAL_DISSENT", text: "Reviewers disagree on a critical claim; an unqualified BUILD is blocked.", refs: review.critical_unresolved.map((c) => c.claim_id) });
  // Dependency-aware: prefer a planned or running test whose prerequisites already have confirmed evidence.
  const confirmed = new Set(i.experiments.filter((e) => e.status === "SUCCEEDED" && e.outcome_status === "CONFIRMED").map((e) => e.id));
  const candidates = i.experiments.filter((e) => ["PLANNED", "RUNNING"].includes(e.status));
  const waiting = (e: Experiment) => (e.prerequisite_ids ?? []).filter((p) => !confirmed.has(p));
  const next = candidates.find((e) => !waiting(e).length) ?? candidates[0];
  return { decision_version: DECISION_VERSION, recommendation: decision, hold, reasons, critical_flags: criticalFlags, next_experiment: next ? { id: next.id, title: next.title, waiting_on: waiting(next) } : null, model_prose_used: false, success_probability: null };
}
