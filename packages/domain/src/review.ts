/** Mirror of venture_os.services.review. Reviewer output is untrusted; code audits every ID. */
import { D, type Dec, s } from "./decimal";
import type { ReviewBundle, Reviewer, Verdict } from "./types";

export const VERDICTS = ["SUPPORTED", "NOT_SUPPORTED", "CONTESTED", "UNCLEAR"];
export const AGREEMENT_TARGET = "0.90";
export const MIN_COVERAGE = "0.80";
export const MAX_ROUNDS = 2;

export interface RejectedVerdict extends Verdict { problems: string[] }
export interface Audit { accepted: Verdict[]; rejected: RejectedVerdict[] }

export function auditReviewerOutput(output: { verdicts?: Verdict[] } | null | undefined, bundle: ReviewBundle): Audit {
  const claimIds = new Set(bundle.claims.map((c) => c.id));
  const evidenceIds = new Set(bundle.evidence.map((e) => e.id));
  const linked = new Map(bundle.claims.map((c) => [c.id, new Set(c.evidence_ids ?? [])]));
  const accepted: Verdict[] = [], rejected: RejectedVerdict[] = [];
  for (const v of output?.verdicts ?? []) {
    const cited = [...(v.evidence_ids ?? [])];
    const problems: string[] = [];
    if (!claimIds.has(v.claim_id)) problems.push("unknown claim id");
    if (!VERDICTS.includes(v.verdict)) problems.push("invalid verdict value");
    const unknown = cited.filter((e) => !evidenceIds.has(e));
    if (unknown.length) problems.push(`cites evidence not in frozen bundle: ${unknown.join(", ")}`);
    if (v.verdict === "SUPPORTED" && linked.has(v.claim_id)) {
      if (!cited.some((e) => linked.get(v.claim_id)!.has(e))) problems.push("SUPPORTED verdict cites no evidence linked to this claim");
    }
    if (problems.length) rejected.push({ ...v, problems }); else accepted.push(v);
  }
  return { accepted, rejected };
}

const ratio = (a: Dec, b: Dec): Dec | null => (b.eq(0) ? null : a.div(b).toDecimalPlaces(4, D.ROUND_HALF_EVEN));

export interface ClaimAgreement { claim_id: string; weight: string; status: string; a: string | null; b: string | null; skeptic: string | null }
export interface AgreementMetrics {
  round: number; status: string; agreement_ratio: string | null; coverage_ratio: string | null; agreement_target: string; target_note: string;
  independent_families: string[]; available_families: string[]; unavailable_reviewers: { role: string; reason: string | null | undefined }[];
  cross_family_reviewed: boolean; notes: string[]; critical_unresolved: { claim_id: string; text: string; verdicts: Record<string, string | null> }[]; claims: ClaimAgreement[];
}

const weightStr = (w: number | string) => new D(String(w)).toFixed();

export function computeAgreement(bundle: ReviewBundle, reviewers: (Reviewer & { verdicts: Verdict[] })[], roundNumber = 1): AgreementMetrics {
  const material = bundle.claims.filter((c) => c.material);
  const total = material.reduce((a, c) => a.plus(String(c.weight ?? 1)), new D(0));
  const available = reviewers.filter((r) => r.available);
  const independent: typeof reviewers = [];
  const seen = new Set<string>();
  for (const r of available) {
    if (r.role === "skeptic") continue;
    if (!seen.has(r.family)) { independent.push(r); seen.add(r.family); }
  }
  const families = [...new Set(available.map((r) => r.family))].sort();
  const notes: string[] = [];
  const skeptic = available.find((r) => r.role === "skeptic");
  if (skeptic && seen.has(skeptic.family)) notes.push("skeptic shares a model family with a primary reviewer; not counted as a vote");
  const [a, b] = [independent[0] ?? null, independent[1] ?? null];
  const find = (r: { verdicts: Verdict[] } | null | undefined, id: string) => (r ? r.verdicts.find((v) => v.claim_id === id) ?? null : null);
  let reviewed = new D(0), agreedW = new D(0);
  const critical: AgreementMetrics["critical_unresolved"] = [];
  const perClaim: ClaimAgreement[] = [];
  for (const claim of material) {
    const w = new D(String(claim.weight ?? 1));
    const va = find(a, claim.id), vb = find(b, claim.id), vs = find(skeptic, claim.id);
    const supported = claim.state === "VERIFIED" || claim.state === "ESTIMATED";
    const comparable = Boolean(va && vb && supported);
    const agreed = comparable && va!.verdict === vb!.verdict;
    if (comparable) { reviewed = reviewed.plus(w); if (agreed) agreedW = agreedW.plus(w); }
    const dissent = (comparable && !agreed) || Boolean(vs && (vs.verdict === "NOT_SUPPORTED" || vs.verdict === "CONTESTED") && supported);
    const isCritical = Boolean(claim.critical) && dissent;
    if (isCritical) critical.push({ claim_id: claim.id, text: claim.text, verdicts: { a: va?.verdict ?? null, b: vb?.verdict ?? null, skeptic: vs?.verdict ?? null } });
    let status: string;
    if (!supported) status = "UNSUPPORTED";
    else if (!(va || vb)) status = "UNREVIEWED";
    else if (!comparable) status = "SINGLE_REVIEW";
    else if (agreed && !dissent) status = "AGREED";
    else status = "DISAGREED";
    if (isCritical) status = "CRITICAL_CONTESTED";
    perClaim.push({ claim_id: claim.id, weight: weightStr(claim.weight ?? 1), status, a: va?.verdict ?? null, b: vb?.verdict ?? null, skeptic: vs?.verdict ?? null });
  }
  const agreement = ratio(agreedW, reviewed);
  const coverage = ratio(reviewed, total);
  let status: string;
  if (independent.length < 2) status = "LIMITED_INDEPENDENCE";
  else if (coverage === null || coverage.lt(MIN_COVERAGE)) status = "INSUFFICIENT_COVERAGE";
  else if (critical.length) status = roundNumber >= MAX_ROUNDS ? "CONTESTED" : "CHALLENGE_NEEDED";
  else if (agreement !== null && agreement.gte(AGREEMENT_TARGET)) status = "ALIGNED";
  else status = roundNumber >= MAX_ROUNDS ? "CONTESTED" : "CHALLENGE_NEEDED";
  return {
    round: roundNumber, status, agreement_ratio: s(agreement, 4), coverage_ratio: s(coverage, 4), agreement_target: AGREEMENT_TARGET,
    target_note: "internal quality signal; not forced, not correctness, not success odds",
    independent_families: independent.map((r) => r.family), available_families: families,
    unavailable_reviewers: reviewers.filter((r) => !r.available).map((r) => ({ role: r.role, reason: r.unavailable_reason ?? null })),
    cross_family_reviewed: independent.length >= 2, notes, critical_unresolved: critical, claims: perClaim,
  };
}
