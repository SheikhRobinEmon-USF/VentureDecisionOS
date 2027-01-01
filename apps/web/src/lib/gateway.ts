import type { BudgetPlan, BudgetRequest, ConcentrationResult, RevenueAccount, DependencyPlan, Claim, Evidence, Experiment, Forecast, ForecastVersion, Outcome, ReviewRound, Scenario, ScenarioInputs, ScenarioResult, Venture, VentureEvaluation, RoundEvaluation, Snapshot } from "@vdos/domain";

export interface VentureSummary { id: string; name: string; label: string; idea: string; industry: string; countries: string[]; stage: string }
export interface Capabilities {
  mode: "local" | "demo";
  ollama?: { base_url: string; market: { model: string | null; available: boolean; reason?: string; family?: string }; skeptic: { model: string | null; available: boolean; reason?: string; family?: string } };
  hosted?: { provider: string; enabled: boolean; model: string | null; key_configured: boolean; available: boolean; reason?: string; family?: string };
  independent_families_available: number;
  source_adapters: { id: string; available: boolean; key_required?: boolean; note?: string; allowlist?: string[] }[];
  demo_note?: string;
}
export interface ResearchRun { id: string; venture_id: string; status: string; steps: { name: string; status: string; detail?: string; at: string }[]; error?: string | null; result?: { created_claims?: string[]; contradictions?: unknown[]; note?: string } | null; deduplicated?: boolean; created_at?: string }
export interface VentureInput { name: string; idea: string; industry?: string; problem?: string; buyer?: string; countries: ("US" | "BD")[]; primary_country?: "US" | "BD"; stage?: string; budget?: { amount: string; currency: string }; constraints?: string[] }
export interface ClaimProposal { text: string; kind: string; quote?: string; snapshot_id?: string; metric_value?: string; metric_unit?: string; period?: string; geography?: "US" | "BD"; material?: boolean; critical?: boolean; weight?: number }
export interface ExperimentInput { title: string; hypothesis: string; method: string; metric: string; denominator: string; success_gate?: string | null; failure_gate?: string | null; status: "PROPOSED" | "PLANNED"; prerequisite_ids?: string[] }
export interface EventInput { title: string; outcome_definition: string; denominator: string; geography: "US" | "BD"; start_date: string; deadline: string; evaluator: string; evidence_standard: string }
export interface LockInput { probability?: string | null; confidence_label?: "LOW" | "MEDIUM" | "HIGH" | null; rationale: string; assumptions: string[]; evidence_snapshot_id?: string | null }
export interface DecisionSnapshot { id: string; inputs_hash: string; recommendation: string; manual: { decision: string; rationale: string; at: string; by: string; note: string } | null; evaluation: VentureEvaluation }
export interface IdeaSuggestion { name: string; idea: string; industry: string; buyer: string; key_assumption: string }

export interface SavedBudgetPlan { id: string; label: string; created_at: string; inputs_hash: string; request: BudgetRequest; result: BudgetPlan }

export interface ConcentrationInput { scenario_id: string; accounts: RevenueAccount[]; loss: { account_ids: string[]; month: number } }
export type ConcentrationAnalysis = ConcentrationResult & { scenario: { id: string; name: string; version: number } };
export interface SavedConcentration { id: string; venture_id: string; scenario_id: string; label: string; created_at: string; inputs_hash: string; request: ConcentrationInput; result: ConcentrationAnalysis }

export class GatewayError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

export interface DataGateway {
  readonly mode: "local" | "demo";
  capabilities(): Promise<Capabilities>;
  health(): Promise<{ status: string; database?: string }>;
  listVentures(): Promise<VentureSummary[]>;
  getVenture(id: string): Promise<Venture>;
  evaluate(id: string): Promise<VentureEvaluation>;
  createVenture(input: VentureInput): Promise<Venture>;
  updateVenture(id: string, patch: Partial<Venture> & { expected_revision?: number }): Promise<Venture>;
  deleteVenture(id: string): Promise<void>;
  evidence(): Promise<Evidence[]>;
  snapshot(id: string): Promise<Snapshot>;
  proposeClaim(ventureId: string, p: ClaimProposal): Promise<Claim>;
  startResearch(input: { venture_id: string; countries: string[]; urls: string[]; use_worldbank: boolean; extract_with_model: boolean }): Promise<ResearchRun>;
  researchRun(id: string): Promise<ResearchRun>;
  cancelResearch(id: string): Promise<ResearchRun>;
  indicators(countries: string[]): Promise<{ observations: Evidence[]; note: string }>;
  compute(inputs: ScenarioInputs): Promise<ScenarioResult>;
  saveScenario(ventureId: string, name: string, inputs: ScenarioInputs, parentId: string | null): Promise<Scenario>;
  startReview(ventureId: string): Promise<{ round: ReviewRound; evaluation: RoundEvaluation }>;
  createExperiment(ventureId: string, e: ExperimentInput): Promise<Experiment>;
  updateExperiment(ventureId: string, id: string, patch: Partial<Experiment>): Promise<Experiment>;
  createEvent(ventureId: string, e: EventInput): Promise<Forecast["event"]>;
  lockForecast(eventId: string, l: LockInput): Promise<ForecastVersion>;
  mutateForecast(eventId: string, versionHash: string): Promise<never>;
  recordOutcome(eventId: string, o: { status: string; note: string; evidence: string; illustrative: boolean }): Promise<Outcome>;
  snapshotDecision(ventureId: string, manual?: { decision: string; rationale: string }): Promise<DecisionSnapshot>;
  exportDossier(ventureId: string, format: "json" | "md"): Promise<string>;
  suggestIdeas(input: { industry: string; countries: string[]; budget: string; problem_space: string }): Promise<{ ideas: IdeaSuggestion[]; model: { id: string; family: string } }>;
  validationPlan(ventureId: string): Promise<DependencyPlan>;
  planResearchBudget(request: BudgetRequest): Promise<BudgetPlan>;
  saveResearchBudget(request: BudgetRequest & { label?: string }): Promise<SavedBudgetPlan>;
  listResearchBudgets(): Promise<SavedBudgetPlan[]>;
  previewConcentration(ventureId: string, input: ConcentrationInput): Promise<ConcentrationAnalysis>;
  saveConcentration(ventureId: string, input: ConcentrationInput & { label?: string }): Promise<SavedConcentration>;
  listConcentration(ventureId: string): Promise<SavedConcentration[]>;
  reset(): Promise<void>;
}
