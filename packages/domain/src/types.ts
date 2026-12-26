export type ClaimKind = "OBSERVED" | "OFFICIAL_STATISTIC" | "DOCUMENTED_FACT" | "DERIVED_ESTIMATE" | "HYPOTHESIS" | "CONTRADICTED" | "UNVERIFIED";
export type VerificationState = "VERIFIED" | "UNVERIFIED" | "CONTRADICTED" | "MISSING" | "HYPOTHESIS" | "ESTIMATED";

export interface Claim {
  id: string; venture_id?: string; text: string; kind: ClaimKind | string; state: VerificationState | string;
  quote?: string | null; source_ids: string[]; evidence_ids: string[]; snapshot_id?: string | null;
  metric_key?: string | null; metric_value?: string | null; metric_unit?: string | null; period?: string | null; geography?: string | null;
  material: boolean; critical: boolean; weight: number | string; author?: string; label?: string;
  verification_reasons?: string[]; derivation?: { formula: string; inputs: { label: string; value?: string | null; state?: string; claim_id?: string }[] };
  conflicts?: { claim_id: string; explanation: string }[]; evidence_needed?: string; research_run?: string; version?: number;
  retrieved_at?: string | null; snapshot_hash?: string | null;
}

export interface Evidence {
  id: string; source_id: string; snapshot_id: string; locator: string; excerpt: string; url?: string; human_url?: string; retrieved_at?: string;
  period?: string; geography?: string; value?: string | null; unit?: string; indicator?: string; indicator_name?: string; category?: string; source_last_updated?: string;
}

export interface Source {
  id: string; publisher: string; title: string; url: string | null; kind: string; license: string | null; status: string;
  status_reason?: string; snapshot_id: string | null; retrieved_at: string | null; label: string; raw_sha256?: string; text_sha256?: string; transformation?: string[];
  locator?: string;
}

export interface Verdict { claim_id: string; verdict: string; evidence_ids: string[]; rationale?: string; critical?: boolean }
export interface Reviewer {
  role: "market" | "finance" | "skeptic" | string; family: string; model_id: string; runtime: string;
  available: boolean; unavailable_reason?: string | null; raw_output?: { verdicts: Verdict[] } | null; verdicts?: Verdict[];
}
export interface ReviewBundle { claims: Pick<Claim, "id" | "text" | "state" | "evidence_ids" | "material" | "critical" | "weight">[]; evidence: Evidence[] }
export interface ReviewRound { id: string; venture_id: string; round: number; created_at: string; fixture_kind: string; fixture_note?: string; bundle_hash: string; bundle: ReviewBundle; reviewers: Reviewer[] }

export interface RubricAnswer { level: number | null; evidence_ids: string[]; limitations?: string }
export interface Flag { id: string; category: string; text: string; critical: boolean; resolved: boolean; refs: string[] }
export interface Experiment {
  id: string; title: string; hypothesis: string; method: string; metric: string; denominator: string;
  success_gate: string | null; failure_gate: string | null; status: string; outcome_status: string | null; created_at: string; label?: string; note?: string;
  prerequisite_ids?: string[]; start_check?: { prerequisite_ids: string[]; prerequisites_satisfied: boolean } | null;
}
export interface ForecastEvent { id: string; title: string; outcome_definition: string; denominator: string; geography: string; start_date: string; deadline: string; evaluator: string; evidence_standard: string }
export interface ForecastVersion {
  event_id: string; event_definition_hash: string; version_number: number; previous_version_hash: string | null; locked_at: string; created_by: string;
  evidence_snapshot_id: string | null; assumptions: string[]; probability: string | null; calibration: "UNCALIBRATED"; confidence_label: string | null; rationale: string; version_hash: string;
}
export interface Outcome { id: string; event_id: string; status: string; recorded_at: string; recorded_by: string; note: string; evidence: string; illustrative: boolean }
export interface Forecast { event: ForecastEvent; versions: ForecastVersion[]; outcomes: Outcome[] }

export interface Scenario { id: string; name: string; version: number; created_at: string; created_by: string; label: string; note?: string; inputs: import("./economics").ScenarioInputs; parent_id?: string | null }

export interface Venture {
  id: string; name: string; label: string; fictional_note?: string; idea: string; industry: string; problem: string; buyer: string;
  countries: string[]; primary_country: string; stage: string; budget: { amount: string; currency: string }; constraints: string[]; created_at: string;
  claims: Claim[]; sources: Source[]; competitors: { id: string; name: string; label: string; positioning: string; strengths: string; weaknesses: string; pricing: string; claim_ids: string[] }[];
  segments: { id: string; name: string; label: string; claim_ids: string[] }[];
  swot: Record<"strengths" | "weaknesses" | "opportunities" | "threats", { text: string; claim_ids: string[]; label: string }[]>;
  market_model: { method: string; formula: string; inputs: { label: string; value: string | null; claim_id?: string; state: string; note?: string }[]; adoption_scenarios: string[]; status: string; note: string };
  scenarios: Scenario[]; experiments: Experiment[]; forecasts: Forecast[]; rubric_answers: Record<string, RubricAnswer>; flags: Flag[];
  review_rounds: ReviewRound[]; stage_threshold: string; research_runs: { id: string; status: string; mode: string; note: string; started_at: string; finished_at: string; steps: string[] }[];
  audit: { at: string; actor: string; action: string; ref: string }[];
  manual_decision?: { decision: string; rationale: string; at: string; by: string } | null;
}

export interface Snapshot { id: string; source_id: string; status: string; text: string; geography: string; reporting_period: string; retrieved_at: string; raw_sha256: string; text_sha256: string; publisher: string; license: string; transformation: string[] }
export interface SeedData { schema_version: string; generated_at: string; label_legend: Record<string, string>; snapshots: Snapshot[]; evidence: Evidence[]; contradictions_detected: unknown[]; ventures: Venture[] }
