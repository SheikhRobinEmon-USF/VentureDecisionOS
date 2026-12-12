import type { Claim, Evidence, Venture } from "./types";

const DAY = 86_400_000;
const WARNING_DAYS = 30;
export const FRESHNESS_POLICY = "evidence-freshness-1.0.0";
export type FreshnessStatus = "EXPIRED" | "DUE_SOON" | "UNKNOWN" | "CURRENT";
export interface AffectedAssumption { claim_id: string; label: string; scenario_id: string | null }
export interface EvidenceFreshnessRow {
  evidence_id: string | null;
  snapshot_id: string | null;
  claim_ids: string[];
  assumptions: AffectedAssumption[];
  supports_decision: boolean;
  status: FreshnessStatus;
  captured_on: string | null;
  expires_on: string | null;
  max_age_days: number;
  days_remaining: number | null;
}
export interface EvidenceFreshnessReport {
  as_of: string;
  policy: string;
  warning_days: number;
  decision_status: "REVALIDATION_REQUIRED" | "CURRENT" | "UNKNOWN";
  rows: EvidenceFreshnessRow[];
}

/** Calendar day on the stored capture, matching the UTC capture dates used by the adapters. */
function dateValue(raw?: string | null): number | null {
  const date = raw?.slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000")) return null;
  const value = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(value) && new Date(value).toISOString().slice(0, 10) === date ? value : null;
}

export function freshnessDecisionStatus(rows: EvidenceFreshnessRow[], asOf: string): EvidenceFreshnessReport["decision_status"] {
  const relevant = rows.filter((row) => row.supports_decision);
  if (relevant.some((row) => row.expires_on && row.expires_on <= asOf)) return "REVALIDATION_REQUIRED";
  return relevant.length && relevant.every((row) => row.expires_on && row.captured_on && row.captured_on <= asOf) ? "CURRENT" : "UNKNOWN";
}

export function evidenceFreshness(v: Venture, asOf: string, evidence: Evidence[] = []): EvidenceFreshnessReport {
  const today = dateValue(asOf);
  if (today === null || asOf.length !== 10) throw new Error("Expected a valid ISO evaluation date");
  const sources = new Map(v.sources.map((source) => [source.id, source]));
  const records = new Map(evidence.map((item) => [item.id, item]));
  const rubric = new Set(Object.values(v.rubric_answers ?? {}).flatMap((item) => item.evidence_ids ?? []));
  const base = v.scenarios.find((s) => s.name === "Base") ?? v.scenarios[0];
  const assumptions: AffectedAssumption[] = [
    ...v.market_model.inputs.flatMap((i) => i.claim_id ? [{ claim_id: i.claim_id, label: i.label, scenario_id: null }] : []),
    ...v.scenarios.flatMap((s) => Object.entries(s.inputs.assumption_claim_ids ?? {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).flatMap(([field, id]) =>
      id ? [{ claim_id: id, label: field, scenario_id: s.id }] : [])),
  ];
  const groups = new Map<string, { id: string | null; claims: Claim[] }>();
  for (const claim of v.claims) {
    const ids = [...new Set(claim.evidence_ids)];
    if (!ids.length && (claim.source_ids.length || claim.snapshot_id)) {
      groups.set(`claim:${claim.id}`, { id: null, claims: [claim] });
    }
    for (const id of ids) {
      const key = `evidence:${id}`;
      const group = groups.get(key);
      if (group) group.claims.push(claim);
      else groups.set(key, { id, claims: [claim] });
    }
  }

  const priority = { EXPIRED: 0, DUE_SOON: 1, UNKNOWN: 2, CURRENT: 3 };
  const rows = [];
  for (const [key, { id, claims }] of groups) {
    const item = id ? records.get(id) : undefined;
    const snapshotId = id ? item?.snapshot_id : claims[0].snapshot_id;
    const linked = (item ? [item.source_id] : claims.flatMap((claim) => claim.source_ids)).map((sid) => sources.get(sid));
    const maxAge = linked.some((source) => source?.kind === "OFFICIAL_VENDOR_PAGE") ? 90 :
      linked.some((source) => source?.kind === "OFFICIAL_API") || claims.some((claim) => claim.kind === "OFFICIAL_STATISTIC") ? 365 : 180;
    // A later capture for the same URL cannot extend a deadline on a different snapshot.
    const matchingSource = linked.find((s) => s && s.snapshot_id === snapshotId && s.retrieved_at);
    const matchingClaim = claims.find((c) => c.snapshot_id === snapshotId && c.retrieved_at);
    const captured = snapshotId ? dateValue(item?.retrieved_at ?? matchingClaim?.retrieved_at ?? matchingSource?.retrieved_at) : null;
    const expiry = captured === null ? null : new Date(captured + maxAge * DAY).toISOString();
    const expires = captured !== null && captured <= today && expiry?.length === 24 ? captured + maxAge * DAY : null;
    const remaining = expires === null ? null : (expires - today) / DAY;
    const status: FreshnessStatus = remaining === null ? "UNKNOWN" : remaining <= 0 ? "EXPIRED" : remaining <= WARNING_DAYS ? "DUE_SOON" : "CURRENT";
    const claimIds = claims.map((c) => c.id).sort();
    const affected = assumptions.filter((a) => claimIds.includes(a.claim_id));
    const supports = claims.some((c) => c.critical || c.material || rubric.has(c.id)) ||
      (id !== null && rubric.has(id)) || affected.some((a) => a.scenario_id === null || a.scenario_id === base?.id);
    const row: EvidenceFreshnessRow = {
      evidence_id: id, snapshot_id: snapshotId ?? null, claim_ids: claimIds, assumptions: affected, supports_decision: supports,
      status, max_age_days: maxAge, days_remaining: remaining,
      captured_on: captured === null ? null : new Date(captured).toISOString().slice(0, 10),
      expires_on: expires === null ? null : expiry!.slice(0, 10),
    };
    rows.push({ key, row, importance: claims.some((c) => c.critical) ? 0 : supports ? 1 : 2 });
  }
  rows.sort((a, b) => priority[a.row.status] - priority[b.row.status] || a.importance - b.importance ||
    (a.row.days_remaining ?? 0) - (b.row.days_remaining ?? 0) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const results = rows.map(({ row }) => row);
  return { policy: FRESHNESS_POLICY, as_of: asOf, warning_days: WARNING_DAYS, decision_status: freshnessDecisionStatus(results, asOf), rows: results };
}

export interface DecisionFreshnessHistory {
  current: number;
  tracked: number;
  legacy: number;
  decisions: { id: string; recommendation: string; status: EvidenceFreshnessReport["decision_status"]; expired_claim_ids: string[] }[];
}

export function decisionFreshnessHistory(
  records: { id: string; recommendation: string; report?: EvidenceFreshnessReport | null }[], asOf: string,
): DecisionFreshnessHistory {
  const decisions = records.flatMap(({ id, recommendation, report }) => {
    if (!report) return [];
    const impacted = report.rows.filter((row) => row.supports_decision && row.expires_on && row.expires_on <= asOf);
    return [{
      id, recommendation, status: freshnessDecisionStatus(report.rows, asOf),
      expired_claim_ids: [...new Set(impacted.flatMap((row) => row.claim_ids))].sort(),
    }];
  });
  return {
    current: decisions.filter((item) => item.status === "CURRENT").length,
    tracked: decisions.length, legacy: records.length - decisions.length, decisions,
  };
}
