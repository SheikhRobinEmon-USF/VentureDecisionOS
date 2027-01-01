"use client";
import type { Claim, Evidence, Experiment, ForecastVersion, Outcome, ReviewRound, RoundEvaluation, Scenario, ScenarioInputs, ScenarioResult, Snapshot, Venture, VentureEvaluation } from "@vdos/domain";
import { path as P } from "@vdos/contracts";
import { API_BASE } from "./config";
import { GatewayError, type SavedBudgetPlan, type ConcentrationInput, type ConcentrationAnalysis, type SavedConcentration, type Capabilities, type DataGateway, type DecisionSnapshot, type ResearchRun, type VentureSummary } from "./gateway";

async function req<T>(path: string, init?: RequestInit & { json?: unknown; raw?: boolean }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers: { ...(init?.json !== undefined ? { "content-type": "application/json" } : {}), ...init?.headers }, body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body });
  } catch {
    throw new GatewayError("API_UNREACHABLE", `The local API at ${API_BASE} is not reachable. Start it with "make api" (see README).`, 0);
  }
  if (!res.ok) {
    let code = `HTTP_${res.status}`, message = res.statusText;
    try {
      const body = await res.json();
      const d = body.detail;
      if (d && typeof d === "object" && "message" in d) { code = d.code ?? code; message = d.message; }
      else if (Array.isArray(d)) { code = "VALIDATION"; message = d.map((x: { loc?: string[]; msg: string }) => `${(x.loc ?? []).slice(1).join(".")}: ${x.msg}`).join("; "); }
    } catch { /* non-JSON error */ }
    throw new GatewayError(code, message, res.status);
  }
  if (init?.raw) return (await res.text()) as T;
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export class HttpGateway implements DataGateway {
  readonly mode = "local" as const;
  capabilities() { return req<Capabilities>(P("capabilities")); }
  health() { return req<{ status: string; database?: string }>(P("health")); }
  listVentures() { return req<VentureSummary[]>(P("listVentures")); }
  getVenture(id: string) { return req<Venture>(P("getVenture", { vid: id })); }
  evaluate(id: string) { return req<VentureEvaluation>(P("evaluate", { vid: id })); }
  createVenture(input: Parameters<DataGateway["createVenture"]>[0]) { return req<Venture>(P("createVenture"), { method: "POST", json: input }); }
  updateVenture(id: string, patch: Partial<Venture> & { expected_revision?: number }) { return req<Venture>(P("updateVenture", { vid: id }), { method: "PATCH", json: patch }); }
  deleteVenture(id: string) { return req<void>(P("deleteVenture", { vid: id }), { method: "DELETE" }); }
  evidence() { return req<Evidence[]>(P("evidence")); }
  snapshot(id: string) { return req<Snapshot>(P("snapshot", { snapshot_id: id })); }
  proposeClaim(vid: string, p: Parameters<DataGateway["proposeClaim"]>[1]) { return req<Claim>(P("proposeClaim", { vid }), { method: "POST", json: p }); }
  startResearch(input: Parameters<DataGateway["startResearch"]>[0]) { return req<ResearchRun>(P("startResearch"), { method: "POST", json: input }); }
  researchRun(id: string) { return req<ResearchRun>(P("researchRun", { run_id: id })); }
  cancelResearch(id: string) { return req<ResearchRun>(P("cancelResearch", { run_id: id }), { method: "POST" }); }
  indicators(countries: string[]) { return req<{ observations: Evidence[]; note: string }>(P("indicators", {}, { countries: countries.join(",") })); }
  compute(inputs: ScenarioInputs) { return req<ScenarioResult>(P("compute"), { method: "POST", json: inputs }); }
  saveScenario(vid: string, name: string, inputs: ScenarioInputs, parent_id: string | null) { return req<Scenario>(P("saveScenario", { vid }), { method: "POST", json: { name, inputs, parent_id } }); }
  startReview(vid: string) { return req<{ round: ReviewRound; evaluation: RoundEvaluation }>(P("startReview", { vid }), { method: "POST" }); }
  createExperiment(vid: string, e: Parameters<DataGateway["createExperiment"]>[1]) { return req<Experiment>(P("createExperiment", { vid }), { method: "POST", json: e }); }
  updateExperiment(vid: string, id: string, patch: Partial<Experiment>) { return req<Experiment>(P("updateExperiment", { vid, eid: id }), { method: "PATCH", json: patch }); }
  createEvent(vid: string, e: Parameters<DataGateway["createEvent"]>[1]) { return req<Venture["forecasts"][number]["event"]>(P("createEvent", { vid }), { method: "POST", json: e }); }
  lockForecast(eventId: string, l: Parameters<DataGateway["lockForecast"]>[1]) { return req<ForecastVersion>(P("lockForecast", { event_id: eventId }), { method: "POST", json: l }); }
  mutateForecast(eventId: string, hash: string) { return req<never>(P("mutateForecast", { event_id: eventId, version_hash: hash }), { method: "PATCH", json: { probability: "0.99" } }); }
  recordOutcome(eventId: string, o: Parameters<DataGateway["recordOutcome"]>[1]) { return req<Outcome>(P("recordOutcome", { event_id: eventId }), { method: "POST", json: o }); }
  snapshotDecision(vid: string, manual?: { decision: string; rationale: string }) { return req<DecisionSnapshot>(P("snapshotDecision", { vid }), { method: "POST", json: manual ?? null }); }
  exportDossier(vid: string, format: "json" | "md") { return req<string>(P("exportDossier", { vid }, { format }), { raw: true }); }
  suggestIdeas(input: Parameters<DataGateway["suggestIdeas"]>[0]) { return req<{ ideas: { name: string; idea: string; industry: string; buyer: string; key_assumption: string }[]; model: { id: string; family: string } }>(P("suggestIdeas"), { method: "POST", json: input }); }
  validationPlan(vid: string) { return req<Awaited<ReturnType<DataGateway["validationPlan"]>>>(P("validationPlan", { vid })); }
  planResearchBudget(r: Parameters<DataGateway["planResearchBudget"]>[0]) { return req<Awaited<ReturnType<DataGateway["planResearchBudget"]>>>(P("planResearchBudget"), { method: "POST", json: r }); }
  saveResearchBudget(r: Parameters<DataGateway["saveResearchBudget"]>[0]) { return req<SavedBudgetPlan>(P("saveResearchBudget"), { method: "POST", json: r }); }
  listResearchBudgets() { return req<SavedBudgetPlan[]>(P("listResearchBudgets")); }
  previewConcentration(vid: string, input: ConcentrationInput) { return req<ConcentrationAnalysis>(P("previewConcentration", { vid }), { method: "POST", json: input }); }
  saveConcentration(vid: string, input: ConcentrationInput & { label?: string }) { return req<SavedConcentration>(P("saveConcentration", { vid }), { method: "POST", json: input }); }
  listConcentration(vid: string) { return req<SavedConcentration[]>(P("listConcentration", { vid })); }
  async reset() { await req(P("reset"), { method: "POST" }); }
}
