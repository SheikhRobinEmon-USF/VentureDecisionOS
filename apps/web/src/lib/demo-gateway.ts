"use client";
/**
 * Browser-only gateway for the public static demo. It never calls a backend, a model or the network
 * beyond its own static JSON. All calculations use the same deterministic TypeScript engines that are
 * parity-tested against the Python backend. User changes persist only in this browser (localStorage).
 */
import {
  checkTransition, DependencyError, planDependencies, PrerequisiteUnmet, validateDependencyGraph,
  analyzeConcentration, ConcentrationError, D, BudgetError, buildPlannerContext, contentHash, planResearchBudget, type BudgetRequest,
  decisionFreshnessHistory, dossierJson, dossierMarkdown, evaluateVenture, lockVersion, runScenario, ScenarioError, verifyClaim,
  type Claim, type Evidence, type Experiment, type Forecast, type ForecastVersion, type Outcome, type Scenario, type ScenarioInputs, type SeedData, type Venture,
} from "@vdos/domain";
import { asset } from "./config";
import { GatewayError, type Capabilities, type DataGateway, type DecisionSnapshot, type SavedBudgetPlan, type ConcentrationInput, type ConcentrationAnalysis, type SavedConcentration } from "./gateway";

const KEY = "vdos.demo.state.v1";
const PRE_COMPARISON_SEED_SHA = "1e482c29eb0fa21a517d2a1c6709da9a7126cdc9f3a1eb9fd6775fd48885f709";
interface State { seed_sha: string; ventures: Venture[]; decisions: Record<string, DecisionSnapshot[]>; budget_plans?: SavedBudgetPlan[]; concentration?: SavedConcentration[] }

const uid = (p: string) => `${p}-local-${(globalThis.crypto?.randomUUID?.() ?? Math.random().toString(16).slice(2)).replace(/-/g, "").slice(0, 10)}`;
const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, "+00:00");
const clone = <T,>(x: T): T => structuredClone(x);

function readStore(): State | null {
  try { const raw = globalThis.localStorage?.getItem(KEY); return raw ? (JSON.parse(raw) as State) : null; } catch { return null; }
}
function writeStore(s: State) {
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(s)); } catch { /* storage may be unavailable; the session keeps working in memory */ }
}

function refreshClinicFlowComparison(stored: State, seed: SeedData, sha: string): boolean {
  if (stored.seed_sha !== PRE_COMPARISON_SEED_SHA) return false;
  const current = stored.ventures.find((v) => v.id === "clinicflow");
  const fixture = seed.ventures.find((v) => v.id === "clinicflow");
  const competitors = fixture?.competitors.filter((c) => c.label === "VENDOR_DOCUMENTED");
  if (!current || !fixture || !competitors?.length) return false;

  const claimIds = new Set(competitors.flatMap((c) => c.claim_ids));
  const claims = fixture.claims.filter((c) => claimIds.has(c.id));
  const sourceIds = new Set(claims.flatMap((c) => c.source_ids));
  current.competitors = clone(competitors);
  current.claims.push(...clone(claims.filter((c) => !current.claims.some((existing) => existing.id === c.id))));
  current.sources.push(...clone(fixture.sources.filter((s) => sourceIds.has(s.id) && !current.sources.some((existing) => existing.id === s.id))));
  stored.seed_sha = sha;
  return true;
}

export class DemoGateway implements DataGateway {
  readonly mode = "demo" as const;
  private seed: Promise<{ seed: SeedData; sha: string }> | null = null;
  private state: State | null = null;

  private loadSeed() {
    this.seed ??= (async () => {
      const [seedRes, manRes] = await Promise.all([fetch(asset("/demo-data/seed.json")), fetch(asset("/demo-data/manifest.json"))]);
      if (!seedRes.ok) throw new GatewayError("DEMO_DATA_MISSING", "Demo data could not be loaded.", seedRes.status);
      const seed = (await seedRes.json()) as SeedData;
      const sha = manRes.ok ? ((await manRes.json()) as { sha256: string }).sha256 : seed.generated_at;
      return { seed, sha };
    })();
    return this.seed;
  }

  private async st(): Promise<State> {
    if (this.state) return this.state;
    const { seed, sha } = await this.loadSeed();
    const stored = readStore();
    if (stored && refreshClinicFlowComparison(stored, seed, sha)) writeStore(stored);
    this.state = stored && stored.seed_sha === sha ? stored : { seed_sha: sha, ventures: clone(seed.ventures), decisions: {} };
    return this.state;
  }
  private save() { if (this.state) writeStore(this.state); }
  private async v(id: string): Promise<Venture> {
    const v = (await this.st()).ventures.find((x) => x.id === id);
    if (!v) throw new GatewayError("NOT_FOUND", `Venture ${id} not found`, 404);
    return v;
  }
  private audit(v: Venture, action: string, ref: string) { v.audit.push({ at: now(), actor: "demo-user (this browser)", action, ref }); }

  async capabilities(): Promise<Capabilities> {
    return {
      mode: "demo", independent_families_available: 0,
      source_adapters: [{ id: "pinned-snapshots", available: true, note: "recorded World Bank snapshot shipped with the demo" }, { id: "live-research", available: false, note: "not available in the static demo" }],
      demo_note: "Static demo: recorded research and authored review fixtures with local interactive calculations. No model runs and no backend is contacted.",
    };
  }
  async health() { return { status: "ok", database: "not used (static demo)" }; }
  async listVentures() {
    return (await this.st()).ventures.map((v) => ({ id: v.id, name: v.name, label: v.label, idea: v.idea, industry: v.industry, countries: v.countries, stage: v.stage }));
  }
  async getVenture(id: string) { return clone(await this.v(id)); }
  private async evaluateRecord(v: Venture) {
    const today = new Date();
    const { seed } = await this.loadSeed();
    const timestamps = new Map(seed.snapshots.map((snapshot) => [snapshot.id, snapshot.retrieved_at]));
    const evidence = seed.evidence.map((item) => ({ ...item, retrieved_at: timestamps.get(item.snapshot_id) }));
    return evaluateVenture(v, today.getUTCFullYear(), today.toISOString().slice(0, 10), evidence);
  }
  async evaluate(id: string) {
    const report = await this.evaluateRecord(await this.v(id));
    const history = ((await this.st()).decisions[id] ?? []).map((item) => ({
      id: item.id, recommendation: item.recommendation, report: item.evaluation.evidence_freshness,
    }));
    return { ...report, decision_freshness_history: decisionFreshnessHistory(history, report.evidence_freshness.as_of) };
  }

  async createVenture(input: Parameters<DataGateway["createVenture"]>[0]) {
    const s = await this.st();
    const id = uid("v");
    const primary = input.primary_country ?? input.countries[0];
    const v: Venture = {
      id, name: input.name, label: "USER_ENTERED_LOCAL", fictional_note: "Created in this browser. Stored only in local storage.", idea: input.idea, industry: input.industry ?? "", problem: input.problem ?? "", buyer: input.buyer ?? "",
      countries: input.countries, primary_country: primary, stage: input.stage ?? "Idea", budget: input.budget ?? { amount: "0", currency: "USD" }, constraints: input.constraints ?? [], created_at: now(),
      claims: [{ id: uid("c"), venture_id: id, text: `Initial hypothesis: ${input.problem || input.idea}`, kind: "HYPOTHESIS", state: "HYPOTHESIS", quote: null, source_ids: [], evidence_ids: [], geography: primary, material: true, critical: true, weight: 3, author: "demo-user", label: "HYPOTHESIS", verification_reasons: ["labeled hypothesis; not evidence"] }],
      sources: clone(s.ventures[0]?.sources.filter((x) => x.kind === "OFFICIAL_API") ?? []), competitors: [], segments: [], swot: { strengths: [], weaknesses: [], opportunities: [], threats: [] },
      market_model: { method: "bottom-up", formula: "eligible buyers x annual relevant spend x adoption", inputs: [], adoption_scenarios: [], status: "NOT_ESTABLISHED", note: "No inputs yet. No market size is asserted." },
      scenarios: [], experiments: [], forecasts: [], rubric_answers: {}, flags: [], review_rounds: [], stage_threshold: "70", research_runs: [], audit: [],
    };
    this.audit(v, "venture.created", id);
    s.ventures.push(v); this.save();
    return clone(v);
  }
  async updateVenture(id: string, patch: Partial<Venture>) {
    const v = await this.v(id);
    const allowed: (keyof Venture)[] = ["name", "idea", "industry", "problem", "buyer", "countries", "primary_country", "stage", "budget", "constraints", "rubric_answers", "flags", "swot", "stage_threshold"];
    for (const k of allowed) if (k in patch) (v as unknown as Record<string, unknown>)[k] = clone(patch[k]);
    this.audit(v, "venture.updated", Object.keys(patch).join(","));
    this.save(); return clone(v);
  }
  async deleteVenture(id: string) {
    const s = await this.st(); s.ventures = s.ventures.filter((v) => v.id !== id); s.concentration = (s.concentration ?? []).filter((x) => x.venture_id !== id); this.save();
  }
  async evidence(): Promise<Evidence[]> { return (await this.loadSeed()).seed.evidence; }
  async snapshot(id: string) {
    const snap = (await this.loadSeed()).seed.snapshots.find((x) => x.id === id);
    if (!snap) throw new GatewayError("NOT_FOUND", "Snapshot not in the demo bundle", 404);
    return snap;
  }
  async proposeClaim(ventureId: string, p: Parameters<DataGateway["proposeClaim"]>[1]): Promise<Claim> {
    const v = await this.v(ventureId);
    const snap = p.snapshot_id ? await this.snapshot(p.snapshot_id).catch(() => null) : null;
    const r = verifyClaim({ ...p }, snap);
    const claim: Claim = { id: uid("c"), venture_id: ventureId, text: p.text, kind: ["VERIFIED", "HYPOTHESIS", "ESTIMATED"].includes(r.state) ? r.kind : p.kind, state: r.state, quote: p.quote ?? null, source_ids: snap ? [snap.source_id] : [], evidence_ids: [], snapshot_id: p.snapshot_id ?? null, metric_value: p.metric_value ?? null, metric_unit: p.metric_unit ?? null, period: p.period ?? null, geography: p.geography ?? null, material: p.material ?? true, critical: p.critical ?? false, weight: p.weight ?? 1, author: "demo-user", label: p.kind === "HYPOTHESIS" ? "HYPOTHESIS" : "USER_ENTERED_LOCAL", verification_reasons: r.reasons, retrieved_at: snap?.retrieved_at ?? null, snapshot_hash: snap?.text_sha256 ?? null };
    if (r.state === "VERIFIED" && snap) {
      const match = (await this.evidence()).find((e) => e.snapshot_id === snap.id && p.quote && e.excerpt.toLowerCase().includes(p.quote.trim().toLowerCase()));
      if (match) claim.evidence_ids = [match.id];
    }
    v.claims.push(claim); this.audit(v, "claim.proposed", claim.id); this.save();
    return clone(claim);
  }
  private unavailable(what: string): never { throw new GatewayError("DEMO_UNAVAILABLE", `${what} is not available in the static demo. Run the local app for live research and model reviews.`, 501); }
  async startResearch(): Promise<never> { return this.unavailable("Live research"); }
  async researchRun(): Promise<never> { return this.unavailable("Live research"); }
  async cancelResearch(): Promise<never> { return this.unavailable("Live research"); }
  async startReview(): Promise<never> { return this.unavailable("Running a model review"); }
  async suggestIdeas(): Promise<never> { return this.unavailable("AI idea generation"); }
  async indicators(countries: string[]) {
    return { observations: (await this.evidence()).filter((e) => countries.includes(e.geography ?? "")), note: "World Bank snapshot included with the demo. Indicators without data are omitted." };
  }
  async compute(inputs: ScenarioInputs) {
    try { return runScenario(inputs); } catch (e) { if (e instanceof ScenarioError) throw new GatewayError("INVALID_SCENARIO", e.message, 422); throw e; }
  }
  async saveScenario(ventureId: string, name: string, inputs: ScenarioInputs, parentId: string | null): Promise<Scenario> {
    const v = await this.v(ventureId);
    await this.compute(inputs);
    const version = parentId ? Math.max(0, ...v.scenarios.filter((s) => s.name === name).map((s) => s.version)) + 1 : 1;
    const s: Scenario = { id: uid("s"), name, version, created_at: now(), created_by: "demo-user (this browser)", label: "USER_ENTERED_LOCAL", inputs: clone(inputs), parent_id: parentId };
    v.scenarios.push(s); this.audit(v, "scenario.version_saved", `${name} v${version}`); this.save();
    return clone(s);
  }
  async createExperiment(ventureId: string, e: Parameters<DataGateway["createExperiment"]>[1]): Promise<Experiment> {
    if (e.status === "PLANNED" && !e.success_gate) throw new GatewayError("GATE_REQUIRED", "A PLANNED experiment needs a success gate", 422);
    const v = await this.v(ventureId);
    const x: Experiment = { id: uid("x"), ...e, prerequisite_ids: [...(e.prerequisite_ids ?? [])], success_gate: e.success_gate ?? null, failure_gate: e.failure_gate ?? null, outcome_status: null, created_at: now(), label: "USER_ENTERED_LOCAL" };
    try { validateDependencyGraph([...v.experiments, x]); } catch (err) { if (err instanceof DependencyError) throw new GatewayError("INVALID_DEPENDENCY", err.message, 422); throw err; }
    v.experiments.push(x); this.audit(v, "experiment.created", x.id); this.save();
    return clone(x);
  }
  async updateExperiment(ventureId: string, id: string, patch: Partial<Experiment>) {
    const v = await this.v(ventureId);
    const x = v.experiments.find((e) => e.id === id);
    if (!x) throw new GatewayError("NOT_FOUND", "Experiment not found", 404);
    // Same rules as the API: valid acyclic links, and no start before upstream evidence exists.
    const next: Experiment = { ...x, ...(patch.prerequisite_ids ? { prerequisite_ids: [...patch.prerequisite_ids] } : {}) };
    const siblings = v.experiments.map((e) => (e.id === id ? next : e));
    try {
      if (patch.prerequisite_ids) validateDependencyGraph(siblings);
      const start = patch.status ? checkTransition(siblings, id, patch.status) : null;
      if (start) next.start_check = { ...start, at: now() } as Experiment["start_check"];
    } catch (err) {
      if (err instanceof DependencyError) throw new GatewayError("INVALID_DEPENDENCY", err.message, 422);
      if (err instanceof PrerequisiteUnmet) throw new GatewayError("PREREQUISITE_UNMET", err.message, 409);
      throw err;
    }
    const before = [...(x.prerequisite_ids ?? [])];
    // Every patched field is kept (as before this feature); id, created_at and the start record are not patchable.
    const { id: _id, created_at: _created, start_check: _start, ...fields } = patch;
    Object.assign(x, next, fields, { prerequisite_ids: next.prerequisite_ids ?? [] });
    this.audit(v, "experiment.updated", `${id} ${x.status}`);
    if (JSON.stringify(before) !== JSON.stringify(x.prerequisite_ids ?? [])) this.audit(v, "experiment.prerequisites_changed", id);
    this.save();
    return clone(x);
  }
  async validationPlan(ventureId: string) {
    try { return planDependencies((await this.v(ventureId)).experiments); }
    catch (err) { if (err instanceof DependencyError) throw new GatewayError("INVALID_DEPENDENCY", err.message, 422); throw err; }
  }
  private async findEvent(eventId: string): Promise<[Venture, Forecast]> {
    for (const v of (await this.st()).ventures) { const f = v.forecasts.find((x) => x.event.id === eventId); if (f) return [v, f]; }
    throw new GatewayError("NOT_FOUND", "Forecast event not found", 404);
  }
  async createEvent(ventureId: string, e: Parameters<DataGateway["createEvent"]>[1]) {
    if (e.deadline < e.start_date) throw new GatewayError("INVALID_EVENT", "deadline precedes start date", 422);
    const v = await this.v(ventureId);
    const ev = { id: uid("ev"), ...e };
    v.forecasts.push({ event: ev, versions: [], outcomes: [] }); this.audit(v, "forecast.event_defined", ev.id); this.save();
    return clone(ev);
  }
  async lockForecast(eventId: string, l: Parameters<DataGateway["lockForecast"]>[1]): Promise<ForecastVersion> {
    const [v, f] = await this.findEvent(eventId);
    try {
      const ver = await lockVersion(f.event, f.versions, { ...l, locked_at: now(), created_by: "demo-user (this browser)" });
      f.versions.push(ver); this.audit(v, "forecast.locked", ver.version_hash.slice(0, 16)); this.save();
      return ver;
    } catch (e) { throw new GatewayError("LEDGER_RULE", (e as Error).message, 422); }
  }
  async mutateForecast(): Promise<never> {
    throw new GatewayError("IMMUTABLE_FORECAST", "Locked forecast versions are append-only. Lock a successor version instead.", 409);
  }
  async recordOutcome(eventId: string, o: { status: string; note: string; evidence: string; illustrative: boolean }): Promise<Outcome> {
    const [v, f] = await this.findEvent(eventId);
    if (!f.versions.length) throw new GatewayError("INVALID_OUTCOME", "lock a forecast version before recording outcomes", 422);
    const out: Outcome = { id: uid("o"), event_id: eventId, status: o.status, recorded_at: now(), recorded_by: "demo-user (this browser)", note: o.note, evidence: o.evidence, illustrative: true };
    f.outcomes.push(out); this.audit(v, "forecast.outcome_recorded", `${out.id} ${out.status}`); this.save();
    return clone(out);
  }
  async snapshotDecision(ventureId: string, manual?: { decision: string; rationale: string }): Promise<DecisionSnapshot> {
    const v = await this.v(ventureId);
    const evaluation = await this.evaluateRecord(v);
    const { contentHash } = await import("@vdos/domain");
    const inputs_hash = await contentHash({ claims: v.claims, scenarios: v.scenarios, experiments: v.experiments, rubric_answers: v.rubric_answers, flags: v.flags, review_rounds: v.review_rounds });
    const m = manual ? { ...manual, at: now(), by: "demo-user (this browser)", note: "User judgment. Not an AI-validated conclusion; the system recommendation is preserved alongside it." } : null;
    if (m) v.manual_decision = m;
    const snap: DecisionSnapshot = { id: uid("d"), inputs_hash, recommendation: evaluation.decision.recommendation, manual: m, evaluation };
    const s = await this.st(); (s.decisions[ventureId] ??= []).push(snap);
    this.audit(v, m ? "decision.manual_override" : "decision.snapshot", snap.id); this.save();
    return snap;
  }
  async exportDossier(ventureId: string, format: "json" | "md") {
    const v = await this.v(ventureId);
    const ev = await this.evaluateRecord(v);
    const evidence = await this.evidence();
    return format === "md" ? dossierMarkdown(v, ev, evidence, "demo (recorded research + local calculations)") : JSON.stringify(dossierJson(v, ev, evidence, "demo"), null, 1);
  }
  /** Same context the API builds: claims, expired-evidence claims and each venture's latest decision snapshot. */
  private async plan(request: BudgetRequest) {
    const s = await this.st();
    const ventures = s.ventures.filter((v) => (request.venture_ids ?? []).includes(v.id));
    const freshness = Object.fromEntries(await Promise.all(ventures.map(async (v) => [v.id, (await this.evaluateRecord(v)).evidence_freshness] as const)));
    const latest = Object.fromEntries(ventures.map((v) => [v.id, s.decisions[v.id]?.at(-1)?.id ?? null]));
    try {
      return planResearchBudget(request, buildPlannerContext(ventures, freshness, latest));
    } catch (e) {
      if (e instanceof BudgetError) throw new GatewayError("INVALID_BUDGET_PLAN", e.message, 422);
      throw e;
    }
  }
  async planResearchBudget(request: BudgetRequest) { return this.plan(request); }
  async saveResearchBudget({ label, ...request }: BudgetRequest & { label?: string }): Promise<SavedBudgetPlan> {
    const result = await this.plan(request);
    const s = await this.st();
    const saved: SavedBudgetPlan = {
      id: uid("bp"), created_at: now(), inputs_hash: await contentHash(request), request: clone(request), result,
      label: label?.trim() || `${result.currency} ${result.limits.cost} / ${result.limits.effort_hours} h`,
    };
    // Append-only: a new budget is a new plan; earlier plans are never edited.
    s.budget_plans = [...(s.budget_plans ?? []), saved];
    for (const vid of result.venture_ids) { const v = s.ventures.find((x) => x.id === vid); if (v) this.audit(v, "research_budget.plan_saved", saved.id); }
    this.save();
    return clone(saved);
  }
  async listResearchBudgets() { return clone([...((await this.st()).budget_plans ?? [])].reverse()); }
  /** Same inputs the API loads: the venture's own saved scenario version. Scenarios are only read. */
  async previewConcentration(ventureId: string, input: ConcentrationInput): Promise<ConcentrationAnalysis> {
    const v = await this.v(ventureId);
    const sc = v.scenarios.find((x) => x.id === input.scenario_id);
    if (!sc) throw new GatewayError("NOT_FOUND", `not found: ${input.scenario_id}`, 404);
    try {
      return { ...analyzeConcentration({ ...input, scenario: sc.inputs }), scenario: { id: sc.id, name: sc.name, version: sc.version } };
    } catch (e) {
      if (e instanceof ConcentrationError) throw new GatewayError("INVALID_CONCENTRATION", e.message, 422);
      throw e;
    }
  }
  async saveConcentration(ventureId: string, { label, ...input }: ConcentrationInput & { label?: string }): Promise<SavedConcentration> {
    const result = await this.previewConcentration(ventureId, input);
    const s = await this.st();
    const v = s.ventures.find((x) => x.id === ventureId)!;
    const saved: SavedConcentration = {
      id: uid("ca"), venture_id: ventureId, scenario_id: input.scenario_id, created_at: now(), inputs_hash: await contentHash(input), request: clone(input), result,
      label: label?.trim() || `${result.scenario.name} v${result.scenario.version}, largest share ${new D(result.concentration.largest.share).times(100).toFixed(1)}%`,
    };
    // Append-only: each analysis is a new record; the scenario and earlier analyses are never edited.
    s.concentration = [...(s.concentration ?? []), saved];
    this.audit(v, "concentration.analysis_saved", saved.id);
    this.save();
    return clone(saved);
  }
  async listConcentration(ventureId: string) {
    await this.v(ventureId);
    return clone([...((await this.st()).concentration ?? [])].filter((x) => x.venture_id === ventureId).reverse());
  }
  async reset() {
    try { globalThis.localStorage?.removeItem(KEY); } catch { /* ignore */ }
    this.state = null;
  }
}
