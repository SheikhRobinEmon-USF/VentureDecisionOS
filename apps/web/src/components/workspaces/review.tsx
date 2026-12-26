"use client";
import { Ban, Cpu, Play, ShieldAlert } from "lucide-react";
import { useState } from "react";
import type { RoundEvaluation, Venture } from "@vdos/domain";
import { useCapabilities, useEvaluation, useVentureMutation } from "@/hooks/data";
import { APP_MODE } from "@/lib/config";
import { fmtDate, fmtPct, human } from "@/lib/format";
import { getGateway } from "@/lib/gateway-factory";
import { useDrawer } from "@/providers/app-providers";
import { WithVenture } from "../page";
import { Meter, VerdictHeatmap } from "../viz";
import { Card, ClaimStatus, EmptyState, Loading, ModelRunBadge, Notice, Pill, SectionHeader, Stat, cx } from "../ui";

const VERDICT_TONE: Record<string, string> = { SUPPORTED: "text-verified", NOT_SUPPORTED: "text-contradicted", CONTESTED: "text-contradicted", UNCLEAR: "text-unverified" };
const STATUS_TONE: Record<string, "good" | "bad" | "warn" | "neutral" | "amber"> = { ALIGNED: "good", CONTESTED: "bad", CHALLENGE_NEEDED: "warn", LIMITED_INDEPENDENCE: "warn", INSUFFICIENT_COVERAGE: "warn" };

function Availability() {
  const caps = useCapabilities();
  if (APP_MODE === "demo") return <Notice tone="lock" title="Models do not run in the public demo">Review rounds below are recorded fixtures with explicit labels. Run the local app with Ollama to produce real reviews.</Notice>;
  if (caps.isLoading) return <Loading label="Checking model availability" />;
  if (caps.isError) return <Notice tone="bad" title="Local API unreachable">Start the backend to see model availability.</Notice>;
  const c = caps.data!;
  const chips: [string, { available: boolean; reason?: string; family?: string; model?: string | null }][] = [["Market reviewer (Ollama)", { ...c.ollama!.market }], ["Finance reviewer (hosted, opt-in)", { ...c.hosted!, model: c.hosted!.model }], ["Skeptic (Ollama)", { ...c.ollama!.skeptic }]];
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {chips.map(([label, a]) => (
        <div key={label} className={cx("rounded-xl border p-3.5", a.available ? "border-verified/40" : "border-line")}>
          <p className="flex items-center gap-2 text-sm font-semibold"><Cpu size={15} aria-hidden className={a.available ? "text-verified" : "text-muted"} />{label}</p>
          <p className="mt-1 text-xs text-ink-2">{a.available ? `${a.model ?? ""} (${a.family})` : a.reason}</p>
        </div>
      ))}
      {c.independent_families_available < 2 ? <div className="md:col-span-3"><Notice tone="warn" title="Insufficient model diversity">Fewer than two independent model families are available. One reviewer is still useful, but the board cannot claim consensus.</Notice></div> : null}
    </div>
  );
}

function Metrics({ r }: { r: RoundEvaluation }) {
  const m = r.metrics;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Board status" value={<Pill tone={STATUS_TONE[m.status] ?? "neutral"}>{human(m.status)}</Pill>} sub={`round ${m.round} of max 2`} />
        <Stat label="Agreement on supported material" value={fmtPct(m.agreement_ratio)} sub={`target ${fmtPct(m.agreement_target, 0)}: ${m.target_note}`} tone="amber" />
        <Stat label="Material coverage" value={fmtPct(m.coverage_ratio)} sub="reviewed supported weight / total material weight" />
        <Stat label="Independent families" value={m.independent_families.length} sub={m.independent_families.join(", ") || "none"} tone={m.cross_family_reviewed ? "mineral" : "warn"} />
      </div>
      {m.notes.map((n) => <Notice key={n} tone="info" title="Independence note">{n}</Notice>)}
      {m.unavailable_reviewers.length ? <Notice tone="warn" title="Unavailable reviewers">{m.unavailable_reviewers.map((u) => <p key={u.role}><b>{u.role}</b>: {u.reason ?? "unavailable"}</p>)}</Notice> : null}
    </div>
  );
}

function CriticalDissentPanel({ r, v }: { r: RoundEvaluation; v: Venture }) {
  const { open } = useDrawer();
  const crit = r.metrics.critical_unresolved;
  if (!crit.length) return <Notice tone="info" title="No critical dissent recorded in this round">Absence of dissent on reviewed claims is not proof of correctness.</Notice>;
  return (
    <section aria-labelledby="dissent-title" className="rounded-2xl border border-contradicted/50 bg-contradicted-soft/30 p-5">
      <h3 id="dissent-title" className="flex items-center gap-2 font-display text-lg font-semibold"><ShieldAlert size={18} aria-hidden className="text-contradicted" />Critical dissent ({crit.length})</h3>
      <p className="mt-1 text-sm text-ink-2">Unresolved disagreement on a critical claim blocks an unqualified BUILD regardless of aggregate agreement.</p>
      <ul className="mt-3 space-y-2">{crit.map((c) => <li key={c.claim_id} className="text-sm"><button type="button" className="font-mono text-xs text-amber underline" onClick={() => open({ kind: "claim", id: c.claim_id, ventureId: v.id })}>{c.claim_id}</button> {c.text} <span className="font-mono text-xs text-muted">A {c.verdicts.a ?? "none"}, B {c.verdicts.b ?? "none"}, skeptic {c.verdicts.skeptic ?? "none"}</span></li>)}</ul>
    </section>
  );
}

function Matrix({ r, v }: { r: RoundEvaluation; v: Venture }) {
  const { open } = useDrawer();
  const rows = r.metrics.claims;
  if (!rows.length) return <EmptyState title="No material claims in this bundle" />;
  const cell = (x: string | null) => <span className={cx("font-mono text-xs font-semibold", x ? VERDICT_TONE[x] : "text-faint")}>{x ? human(x) : "not reviewed"}</span>;
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
      <table className="data-table">
        <caption>Support matrix over the frozen bundle. Agreement counts only supported material claims that both independent reviewers evaluated.</caption>
        <thead><tr><th scope="col">Claim</th><th scope="col">Evidence state</th><th scope="col">Reviewer A</th><th scope="col">Reviewer B</th><th scope="col">Skeptic</th><th scope="col">Board</th></tr></thead>
        <tbody>
          {rows.map((c) => {
            const claim = v.claims.find((x) => x.id === c.claim_id);
            return (
              <tr key={c.claim_id}>
                <td className="min-w-[16rem]"><button type="button" className="text-left text-ink hover:text-amber" onClick={() => open({ kind: "claim", id: c.claim_id, ventureId: v.id })}>{claim?.text ?? c.claim_id}</button><p className="font-mono text-[0.68rem] text-muted">{c.claim_id} weight {c.weight}</p></td>
                <td>{claim ? <ClaimStatus state={claim.state} /> : null}</td>
                <td>{cell(c.a)}</td><td>{cell(c.b)}</td><td>{cell(c.skeptic)}</td>
                <td><span className={cx("font-mono text-xs font-semibold", c.status === "AGREED" ? "text-verified" : c.status.includes("CONTESTED") || c.status === "DISAGREED" ? "text-contradicted" : "text-muted")}>{human(c.status)}</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Reviewers({ round, r }: { round: Venture["review_rounds"][number]; r: RoundEvaluation }) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {round.reviewers.map((rv) => {
        const audit = r.audits[rv.role] ?? { accepted: [], rejected: [] };
        return (
          <article key={rv.role} className="rounded-xl border border-line bg-bg-2 p-4">
            <header className="mb-3">
              <p className="eyebrow">{rv.role} reviewer</p>
              <p className="mt-1 font-mono text-xs text-ink-2">{rv.model_id || "no model"}</p>
              <p className="font-mono text-[0.68rem] text-muted">family {rv.family} / runtime {rv.runtime}</p>
            </header>
            {!rv.available ? <Notice tone="warn" title="Unavailable">{rv.unavailable_reason}</Notice> : null}
            {audit.accepted.length ? <ul className="space-y-2">{audit.accepted.map((x) => <li key={x.claim_id} className="text-xs"><span className={cx("font-mono font-semibold", VERDICT_TONE[x.verdict])}>{x.verdict}</span> <span className="font-mono text-muted">{x.claim_id}</span>{x.rationale ? <span className="block text-ink-2">{x.rationale}</span> : null}</li>)}</ul> : rv.available ? <p className="text-xs text-muted">No accepted verdicts.</p> : null}
            {audit.rejected.length ? (
              <div className="mt-3 rounded-lg border border-contradicted/50 p-2.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-contradicted"><Ban size={13} aria-hidden />Rejected by evidence audit ({audit.rejected.length})</p>
                <ul className="mt-1 space-y-1.5">{audit.rejected.map((x) => <li key={x.claim_id + x.verdict} className="text-xs"><span className="font-mono">{x.claim_id} {x.verdict}</span><span className="block text-ink-2">{x.problems.join("; ")}</span></li>)}</ul>
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

/** Static heading, rendered into the exported HTML so it paints before the venture data loads. */
export function ReviewHeader() {
  return (
    <SectionHeader eyebrow="03 AI Review Board" title="Independent reviewers, open disagreement">
      Role-separated reviewers judge the same frozen evidence bundle. Code audits every cited evidence ID. Agreement is a quality signal, never forced, and never a success probability.
    </SectionHeader>
  );
}

export function ReviewWorkspace() {
  return (
    <WithVenture>
      {(v) => <ReviewInner v={v} />}
    </WithVenture>
  );
}

function ReviewInner({ v }: { v: Venture }) {
  const ev = useEvaluation(v.id);
  const [sel, setSel] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const start = useVentureMutation(v.id, () => getGateway().startReview(v.id));
  const rounds = v.review_rounds;
  const idx = sel ?? rounds.length - 1;
  const round = rounds[idx];
  const r = ev.data?.review_rounds[idx];
  const run = async () => { setErr(null); try { await start.mutateAsync(undefined); setSel(null); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } };
  return (
    <div className="space-y-6">
      {APP_MODE === "local" ? <div className="flex justify-end" data-print-hide><button type="button" className="btn btn-primary" onClick={run} disabled={start.isPending}><Play size={15} aria-hidden />{start.isPending ? "Reviewing sequentially" : "Start new review round"}</button></div> : null}
      <Availability />
      {err ? <Notice tone="bad" title="Review could not run">{err}</Notice> : null}
      {!rounds.length ? <EmptyState title="No review rounds yet">Start a round in the local app. Prior rounds are always retained.</EmptyState> : null}
      {round ? (
        <>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Review rounds">
            {rounds.map((x, i) => <button key={x.id} type="button" aria-pressed={i === idx} onClick={() => setSel(i)} className={cx("rounded-lg border px-3 py-1.5 text-sm font-semibold", i === idx ? "border-amber bg-amber-soft text-amber" : "border-line text-muted")}>Round {x.round}</button>)}
            <ModelRunBadge kind={round.fixture_kind} />
            <span className="font-mono text-[0.68rem] text-muted">bundle {round.bundle_hash.slice(0, 16)} / {fmtDate(round.created_at)}</span>
          </div>
          {round.fixture_note ? <p className="text-sm text-ink-2">{round.fixture_note}</p> : null}
          {r ? (
            <>
              <Metrics r={r} />
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
                <Card title="Against the quality bar" eyebrow="Meters">
                  <div className="space-y-5">
                    <Meter label="Agreement on supported material claims" value={r.metrics.agreement_ratio} limit={r.metrics.agreement_target} limitLabel={`Amber tick: ${Number(r.metrics.agreement_target) * 100}% target. A quality signal, never forced.`} />
                    <Meter label="Material coverage" value={r.metrics.coverage_ratio} limit="0.80" limitLabel="Amber tick: 80% minimum coverage before the board can be ALIGNED." />
                    <p className="text-xs text-muted">High agreement on low coverage means little: in this round the reviewers compared {r.metrics.claims.filter((c) => c.a && c.b).length} of {r.metrics.claims.length} material claims.</p>
                  </div>
                </Card>
                <Card title="Verdict heat map" eyebrow="Material claims by reviewer">{r.metrics.claims.length ? <VerdictHeatmap m={r.metrics} /> : <p className="text-sm text-muted">No material claims in this bundle.</p>}</Card>
              </div>
              <CriticalDissentPanel r={r} v={v} />
              <Card title="Support matrix" eyebrow="Material claims"><Matrix r={r} v={v} /></Card>
              <Card title="Side by side reviewers" eyebrow="Raw outputs after audit"><Reviewers round={round} r={r} /></Card>
            </>
          ) : <Loading label="Auditing round" />}
        </>
      ) : null}
    </div>
  );
}
