/** Mirror of venture_os.services.dossier: run every deterministic engine over one venture. */
import { auditReviewerOutput, computeAgreement, type AgreementMetrics, type Audit } from "./review";
import { decide, evidenceConfidence, scoreReadiness, type Confidence, type DecisionResult, type Readiness } from "./decision";
import { runScenario, ScenarioError, type ScenarioSummary } from "./economics";
import { evidenceFreshness, type EvidenceFreshnessReport, type DecisionFreshnessHistory } from "./evidence-freshness";
import type { Evidence, ReviewRound, Scenario, Venture } from "./types";

export interface RoundEvaluation { round_id: string; metrics: AgreementMetrics; audits: Record<string, Audit> }
export interface VentureEvaluation {
  venture_id: string; evidence_freshness: EvidenceFreshnessReport; decision_freshness_history?: DecisionFreshnessHistory; readiness: Readiness; confidence: Confidence; review_rounds: RoundEvaluation[];
  base_scenario_id: string | null; economics_summary: ScenarioSummary | null; economics_error: string | null; decision: DecisionResult;
}

export function evaluateRound(r: ReviewRound): RoundEvaluation {
  const audits: Record<string, Audit> = {};
  const reviewers = r.reviewers.map((rv) => {
    const audit = rv.available ? auditReviewerOutput(rv.raw_output, r.bundle) : { accepted: [], rejected: [] };
    audits[rv.role] = audit;
    return { ...rv, verdicts: audit.accepted };
  });
  return { round_id: r.id, metrics: computeAgreement(r.bundle, reviewers, r.round), audits };
}

export function baseScenario(v: Venture): Scenario | null {
  return v.scenarios.find((s) => s.name === "Base") ?? v.scenarios[0] ?? null;
}

export function evaluateVenture(v: Venture, asOfYear = 2026, asOfDay = `${asOfYear}-11-30`, evidence: Evidence[] = []): VentureEvaluation {
  const byId = Object.fromEntries(v.claims.map((c) => [c.id, c]));
  const rounds = (v.review_rounds ?? []).map(evaluateRound);
  const latest = rounds.length ? rounds[rounds.length - 1].metrics : null;
  const readiness = scoreReadiness(v.rubric_answers ?? {}, byId);
  const confidence = evidenceConfidence(v.claims, v.countries ?? [], asOfYear);
  const base = baseScenario(v);
  let economics: { summary: ScenarioSummary } | null = null; let economicsError: string | null = null;
  if (base) {
    try { economics = runScenario(base.inputs, { sensitivity: false }); } catch (e) { if (e instanceof ScenarioError) economicsError = e.message; else throw e; }
  }
  const decision = decide({ claims: v.claims, readiness, confidence, review: latest, economics, experiments: v.experiments ?? [], flags: v.flags ?? [], stage_threshold: v.stage_threshold ?? "70" });
  return { venture_id: v.id, evidence_freshness: evidenceFreshness(v, asOfDay, evidence), readiness, confidence, review_rounds: rounds, base_scenario_id: base?.id ?? null, economics_summary: economics?.summary ?? null, economics_error: economicsError, decision };
}
