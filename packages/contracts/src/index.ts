/**
 * HTTP endpoints used by the web client. Generated OpenAPI (openapi.json, exported from FastAPI) is the
 * interface truth; test/contract.test.ts fails if any entry here is missing from it.
 */
export const ENDPOINTS = {
  health: ["get", "/healthz"],
  capabilities: ["get", "/api/v1/capabilities"],
  listVentures: ["get", "/api/v1/ventures"],
  createVenture: ["post", "/api/v1/ventures"],
  getVenture: ["get", "/api/v1/ventures/{vid}"],
  updateVenture: ["patch", "/api/v1/ventures/{vid}"],
  deleteVenture: ["delete", "/api/v1/ventures/{vid}"],
  evaluate: ["get", "/api/v1/ventures/{vid}/evaluation"],
  evidence: ["get", "/api/v1/evidence"],
  snapshot: ["get", "/api/v1/snapshots/{snapshot_id}"],
  proposeClaim: ["post", "/api/v1/ventures/{vid}/claims"],
  startResearch: ["post", "/api/v1/research-runs"],
  researchRun: ["get", "/api/v1/research-runs/{run_id}"],
  cancelResearch: ["post", "/api/v1/research-runs/{run_id}/cancel"],
  indicators: ["get", "/api/v1/economics/indicators"],
  compute: ["post", "/api/v1/economics/compute"],
  saveScenario: ["post", "/api/v1/ventures/{vid}/scenarios"],
  startReview: ["post", "/api/v1/ventures/{vid}/review-rounds"],
  createExperiment: ["post", "/api/v1/ventures/{vid}/experiments"],
  updateExperiment: ["patch", "/api/v1/ventures/{vid}/experiments/{eid}"],
  validationPlan: ["get", "/api/v1/ventures/{vid}/validation-plan"],
  createEvent: ["post", "/api/v1/ventures/{vid}/forecast-events"],
  lockForecast: ["post", "/api/v1/forecast-events/{event_id}/versions"],
  mutateForecast: ["patch", "/api/v1/forecast-events/{event_id}/versions/{version_hash}"],
  recordOutcome: ["post", "/api/v1/forecast-events/{event_id}/outcomes"],
  snapshotDecision: ["post", "/api/v1/ventures/{vid}/decisions"],
  exportDossier: ["get", "/api/v1/ventures/{vid}/export"],
  suggestIdeas: ["post", "/api/v1/ideas/suggest"],
  planResearchBudget: ["post", "/api/v1/research-budget/plan"],
  saveResearchBudget: ["post", "/api/v1/research-budget/plans"],
  listResearchBudgets: ["get", "/api/v1/research-budget/plans"],
  previewConcentration: ["post", "/api/v1/ventures/{vid}/concentration"],
  saveConcentration: ["post", "/api/v1/ventures/{vid}/concentration-analyses"],
  listConcentration: ["get", "/api/v1/ventures/{vid}/concentration-analyses"],
  reset: ["post", "/api/v1/workspace/reset"],
} as const satisfies Record<string, readonly ["get" | "post" | "patch" | "put" | "delete", string]>;

export type EndpointName = keyof typeof ENDPOINTS;

/** Fill {param} placeholders with URI-encoded values. Throws if a placeholder is left unfilled. */
export function path(name: EndpointName, params: Record<string, string> = {}, query?: Record<string, string>): string {
  const out = ENDPOINTS[name][1].replace(/\{(\w+)\}/g, (_, k: string) => {
    if (!(k in params)) throw new Error(`missing path parameter ${k} for ${name}`);
    return encodeURIComponent(params[k]);
  });
  const qs = query ? `?${new URLSearchParams(query).toString()}` : "";
  return out + qs;
}
export const method = (name: EndpointName) => ENDPOINTS[name][0].toUpperCase();
