"use client";
import type { Claim, Evidence, Experiment, ForecastVersion, Outcome, ReviewRound, RoundEvaluation, Scenario, ScenarioInputs, ScenarioResult, Snapshot, Venture, VentureEvaluation } from "@vdos/domain";
import { API_BASE } from "./config";
import { GatewayError, type Capabilities, type DataGateway, type DecisionSnapshot, type ResearchRun, type VentureSummary } from "./gateway";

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
  capabilities() { return req<Capabilities>("/api/v1/capabilities"); }
  health() { return req<{ status: string; database?: string }>("/healthz"); }
  listVentures() { return req<VentureSummary[]>("/api/v1/ventures"); }
  getVenture(id: string) { return req<Venture>(`/api/v1/ventures/${encodeURIComponent(id)}`); }
  evaluate(id: string) { return req<VentureEvaluation>(`/api/v1/ventures/${encodeURIComponent(id)}/evaluation`); }
  createVenture(input: Parameters<DataGateway["createVenture"]>[0]) { return req<Venture>("/api/v1/ventures", { method: "POST", json: input }); }
  updateVenture(id: string, patch: Partial<Venture> & { expected_revision?: number }) { return req<Venture>(`/api/v1/ventures/${encodeURIComponent(id)}`, { method: "PATCH", json: patch }); }
  deleteVenture(id: string) { return req<void>(`/api/v1/ventures/${encodeURIComponent(id)}`, { method: "DELETE" }); }
  evidence() { return req<Evidence[]>("/api/v1/evidence"); }
  snapshot(id: string) { return req<Snapshot>(`/api/v1/snapshots/${encodeURIComponent(id)}`); }
  proposeClaim(vid: string, p: Parameters<DataGateway["proposeClaim"]>[1]) { return req<Claim>(`/api/v1/ventures/${encodeURIComponent(vid)}/claims`, { method: "POST", json: p }); }
  startResearch(input: Parameters<DataGateway["startResearch"]>[0]) { return req<ResearchRun>("/api/v1/research-runs", { method: "POST", json: input }); }
  researchRun(id: string) { return req<ResearchRun>(`/api/v1/research-runs/${encodeURIComponent(id)}`); }
  cancelResearch(id: string) { return req<ResearchRun>(`/api/v1/research-runs/${encodeURIComponent(id)}/cancel`, { method: "POST" }); }
  indicators(countries: string[]) { return req<{ observations: Evidence[]; note: string }>(`/api/v1/economics/indicators?countries=${countries.join(",")}`); }
  compute(inputs: ScenarioInputs) { return req<ScenarioResult>("/api/v1/economics/compute", { method: "POST", json: inputs }); }
  saveScenario(vid: string, name: string, inputs: ScenarioInputs, parent_id: string | null) { return req<Scenario>(`/api/v1/ventures/${encodeURIComponent(vid)}/scenarios`, { method: "POST", json: { name, inputs, parent_id } }); }
  startReview(vid: string) { return req<{ round: ReviewRound; evaluation: RoundEvaluation }>(`/api/v1/ventures/${encodeURIComponent(vid)}/review-rounds`, { method: "POST" }); }
  createExperiment(vid: string, e: Parameters<DataGateway["createExperiment"]>[1]) { return req<Experiment>(`/api/v1/ventures/${encodeURIComponent(vid)}/experiments`, { method: "POST", json: e }); }
  updateExperiment(vid: string, id: string, patch: Partial<Experiment>) { return req<Experiment>(`/api/v1/ventures/${encodeURIComponent(vid)}/experiments/${encodeURIComponent(id)}`, { method: "PATCH", json: patch }); }
  createEvent(vid: string, e: Parameters<DataGateway["createEvent"]>[1]) { return req<Venture["forecasts"][number]["event"]>(`/api/v1/ventures/${encodeURIComponent(vid)}/forecast-events`, { method: "POST", json: e }); }
  lockForecast(eventId: string, l: Parameters<DataGateway["lockForecast"]>[1]) { return req<ForecastVersion>(`/api/v1/forecast-events/${encodeURIComponent(eventId)}/versions`, { method: "POST", json: l }); }
  mutateForecast(eventId: string, hash: string) { return req<never>(`/api/v1/forecast-events/${encodeURIComponent(eventId)}/versions/${encodeURIComponent(hash)}`, { method: "PATCH", json: { probability: "0.99" } }); }
  recordOutcome(eventId: string, o: Parameters<DataGateway["recordOutcome"]>[1]) { return req<Outcome>(`/api/v1/forecast-events/${encodeURIComponent(eventId)}/outcomes`, { method: "POST", json: o }); }
  snapshotDecision(vid: string, manual?: { decision: string; rationale: string }) { return req<DecisionSnapshot>(`/api/v1/ventures/${encodeURIComponent(vid)}/decisions`, { method: "POST", json: manual ?? null }); }
  exportDossier(vid: string, format: "json" | "md") { return req<string>(`/api/v1/ventures/${encodeURIComponent(vid)}/export?format=${format}`, { raw: true }); }
  suggestIdeas(input: Parameters<DataGateway["suggestIdeas"]>[0]) { return req<{ ideas: { name: string; idea: string; industry: string; buyer: string; key_assumption: string }[]; model: { id: string; family: string } }>("/api/v1/ideas/suggest", { method: "POST", json: input }); }
  async reset() { await req("/api/v1/workspace/reset", { method: "POST" }); }
}
