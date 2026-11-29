/** Mirror of venture_os.services.forecasts. Locked versions are append-only and hash-chained. */
import { D } from "./decimal";
import { contentHash } from "./canonical";
import type { ForecastEvent, ForecastVersion, Outcome } from "./types";

export const OUTCOME_STATUSES = ["CONFIRMED", "SELF_REPORTED", "DISPUTED", "PENDING", "EXPIRED", "MISSING"] as const;
export const CALIBRATION_LABEL = "UNCALIBRATED" as const;
export class LedgerError extends Error {}

export const eventDefinition = (e: ForecastEvent) => ({
  id: e.id, title: e.title, outcome_definition: e.outcome_definition, denominator: e.denominator, geography: e.geography,
  start_date: e.start_date, deadline: e.deadline, evaluator: e.evaluator, evidence_standard: e.evidence_standard,
});

export interface VersionDraft { locked_at: string; created_by: string; evidence_snapshot_id?: string | null; assumptions?: string[]; probability?: string | null; confidence_label?: string | null; rationale?: string; calibration?: string }

export async function lockVersion(event: ForecastEvent, prior: ForecastVersion[], draft: VersionDraft): Promise<ForecastVersion> {
  if (event.start_date && event.deadline && event.deadline < event.start_date) throw new LedgerError("deadline precedes start date");
  if ((draft.calibration ?? CALIBRATION_LABEL) !== CALIBRATION_LABEL) throw new LedgerError("only UNCALIBRATED forecasts are allowed in the MVP");
  let p: string | null = null;
  if (draft.probability !== null && draft.probability !== undefined && draft.probability !== "") {
    const dp = new D(String(draft.probability));
    if (dp.lt(0) || dp.gt(1)) throw new LedgerError("probability must be between 0 and 1");
    p = dp.toFixed();
  }
  const payload = {
    event_id: event.id,
    event_definition_hash: await contentHash(eventDefinition(event)),
    version_number: prior.length + 1,
    previous_version_hash: prior.length ? prior[prior.length - 1].version_hash : null,
    locked_at: draft.locked_at,
    created_by: draft.created_by,
    evidence_snapshot_id: draft.evidence_snapshot_id ?? null,
    assumptions: draft.assumptions ?? [],
    probability: p,
    calibration: CALIBRATION_LABEL,
    confidence_label: draft.confidence_label ?? null,
    rationale: draft.rationale ?? "",
  };
  return Object.freeze({ ...payload, version_hash: await contentHash(payload) }) as ForecastVersion;
}

export async function verifyChain(versions: ForecastVersion[]): Promise<{ valid: boolean; broken_at: number | null }> {
  let prev: string | null = null;
  for (let i = 0; i < versions.length; i++) {
    const { version_hash, ...payload } = versions[i];
    if (payload.version_number !== i + 1 || payload.previous_version_hash !== prev || (await contentHash(payload)) !== version_hash) return { valid: false, broken_at: i + 1 };
    prev = version_hash;
  }
  return { valid: true, broken_at: null };
}

export function forecastState(event: ForecastEvent, outcomes: Outcome[], today: string): string {
  if (outcomes.length) return outcomes[outcomes.length - 1].status;
  if (event.deadline && today > event.deadline) return "MISSING";
  return "PENDING";
}
