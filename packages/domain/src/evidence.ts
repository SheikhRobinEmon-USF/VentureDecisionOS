import { D, type Dec } from "./decimal";

export const CAUSAL_MARKERS = ["because", "causes", "caused by", "leads to", "drives", "results in", "due to"];
export const normalizeText = (t: string) => t.replace(/ /g, " ").replace(/\s+/g, " ").trim().toLowerCase();
export const numbersIn = (t: string): Dec[] => (t.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? []).map((m) => new D(m.replace(/,/g, "")));

function numberMatches(value: Dec, candidates: Dec[]): boolean {
  return candidates.some((c) => {
    if (c.eq(value)) return true;
    const dp = c.decimalPlaces();
    if (value.toDecimalPlaces(dp, D.ROUND_HALF_EVEN).eq(c)) return true;
    return c.toDecimalPlaces(value.decimalPlaces(), D.ROUND_HALF_EVEN).eq(value);
  });
}

export interface VerifyResult { state: string; kind: string; reasons: string[] }
type ClaimLike = { text?: string; kind?: string; quote?: string | null; metric_value?: string | null; metric_unit?: string | null; period?: string | null; geography?: string | null; derivation?: { formula?: string; inputs?: { label?: string; state?: string }[] } };
type SnapshotLike = { text?: string; reporting_period?: string; geography?: string; status?: string } | null;

/** Mirror of venture_os.services.evidence.verify_claim. */
export function verifyClaim(claim: ClaimLike, snapshot: SnapshotLike): VerifyResult {
  const kind = claim.kind ?? "UNVERIFIED";
  if (kind === "HYPOTHESIS") return { state: "HYPOTHESIS", kind: "HYPOTHESIS", reasons: ["labeled hypothesis; not evidence"] };
  if (kind === "DERIVED_ESTIMATE") {
    if (!claim.derivation?.formula) return { state: "UNVERIFIED", kind: "UNVERIFIED", reasons: ["estimate has no derivation"] };
    const weak = (claim.derivation.inputs ?? []).filter((i) => i.state !== "VERIFIED" && i.state !== "ESTIMATED").map((i) => String(i.label));
    if (weak.length) return { state: "HYPOTHESIS", kind: "DERIVED_ESTIMATE", reasons: [`derivation depends on unverified inputs: ${weak.join(", ")}`] };
    return { state: "ESTIMATED", kind, reasons: ["deterministic derivation from verified inputs"] };
  }
  if (!snapshot) return { state: "MISSING", kind: "UNVERIFIED", reasons: ["no source snapshot is linked"] };
  if (snapshot.status && snapshot.status !== "OK") return { state: "UNVERIFIED", kind: "UNVERIFIED", reasons: [`source snapshot status is ${snapshot.status}; nothing can be verified from it`] };
  const quote = claim.quote ?? "";
  if (!quote.trim()) return { state: "UNVERIFIED", kind: "UNVERIFIED", reasons: ["no quotation supplied"] };
  const nq = normalizeText(quote);
  if (!normalizeText(snapshot.text ?? "").includes(nq)) return { state: "UNVERIFIED", kind: "UNVERIFIED", reasons: ["quotation not found in snapshot"] };
  const reasons = ["quotation found in immutable snapshot"];
  if (claim.metric_value !== null && claim.metric_value !== undefined && claim.metric_value !== "") {
    let dv: Dec;
    try { dv = new D(String(claim.metric_value)); } catch { return { state: "UNVERIFIED", kind: "UNVERIFIED", reasons: ["metric value is not numeric"] }; }
    if (!numberMatches(dv, numbersIn(quote))) return { state: "UNVERIFIED", kind: "UNVERIFIED", reasons: [...reasons, "metric value does not appear in the quotation"] };
    reasons.push("metric value matches quotation");
    if (!claim.metric_unit) return { state: "UNVERIFIED", kind: "UNVERIFIED", reasons: [...reasons, "metric has no unit"] };
  }
  const period = claim.period, sp = snapshot.reporting_period;
  if (period && sp && !String(sp).includes(String(period)) && !quote.includes(String(period)))
    return { state: "UNVERIFIED", kind: "UNVERIFIED", reasons: [...reasons, `claim period ${period} does not match source period ${sp}`] };
  const geo = claim.geography, sg = snapshot.geography;
  if (geo && sg && sg !== "GLOBAL" && !String(sg).split(",").includes(geo))
    return { state: "UNVERIFIED", kind: "UNVERIFIED", reasons: [...reasons, `claim geography ${geo} not covered by source (${sg})`] };
  const text = normalizeText(claim.text ?? "");
  if (CAUSAL_MARKERS.some((m) => text.includes(m)) && !CAUSAL_MARKERS.some((m) => nq.includes(m)))
    return { state: "UNVERIFIED", kind: "UNVERIFIED", reasons: [...reasons, "claim asserts causation that the quotation does not state"] };
  const finalKind = ["OFFICIAL_STATISTIC", "DOCUMENTED_FACT", "OBSERVED"].includes(kind) ? kind : "DOCUMENTED_FACT";
  return { state: "VERIFIED", kind: finalKind, reasons };
}
