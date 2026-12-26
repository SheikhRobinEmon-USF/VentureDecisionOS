"use client";
import Link from "next/link";
import { CircleCheck, CircleDot, Circle, Download, FileJson, FileText, Printer, Save, UserRound } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { evaluateVenture, type RubricAnswer, type Venture, type VentureEvaluation } from "@vdos/domain";
import { useEvaluation, useVentureMutation } from "@/hooks/data";
import { APP_MODE } from "@/lib/config";
import { fmtDate, fmtPct, human } from "@/lib/format";
import { getGateway } from "@/lib/gateway-factory";
import { useDrawer } from "@/providers/app-providers";
import { WithVenture } from "../page";
import { FactorBars, ReadinessRadar } from "../viz";
import { Card, ClaimStatus, Field, Loading, Notice, Pill, SectionHeader, Stat, cx } from "../ui";
import { DecisionBadge } from "./decision-parts";

const GATES: { codes: string[]; title: string; text: string }[] = [
  { codes: ["HOLD_LEGAL_SAFETY"], title: "Legal, safety or prohibited objective", text: "Hold and explain. Never presented as legal advice." },
  { codes: ["MATERIAL_GAPS"], title: "Material evidence gaps", text: "INSUFFICIENT_EVIDENCE, or EXPERIMENT when a viable test with a success gate exists." },
  { codes: ["FATAL_CONTRADICTION", "NEGATIVE_UNIT_ECONOMICS"], title: "Fatal contradiction or impossible economics", text: "STOP or PIVOT with rationale." },
  { codes: ["OPEN_ASSUMPTIONS"], title: "Promising hypothesis with open assumptions", text: "EXPERIMENT." },
  { codes: ["BUILD_CRITERIA_UNMET", "BUILD_CRITERIA_MET"], title: "Stage criteria and evidence thresholds", text: "BUILD only when every threshold is satisfied. No purely AI-generated approval." },
];

function DecisionGateList({ ev }: { ev: VentureEvaluation }) {
  const codes = ev.decision.reasons.map((r) => r.code);
  const hit = GATES.findIndex((g) => g.codes.some((c) => codes.includes(c)));
  return (
    <ol className="space-y-2.5" aria-label="Decision gates in order of precedence">
      {GATES.map((g, i) => {
        const state = i < hit ? "passed" : i === hit ? "decided" : "not reached";
        return (
          <li key={g.title} className={cx("flex gap-3 rounded-xl border p-3", i === hit ? "border-amber/60 bg-amber-soft/30" : "border-line")}>
            <span className="mt-0.5">{state === "passed" ? <CircleCheck size={17} aria-hidden className="text-verified" /> : state === "decided" ? <CircleDot size={17} aria-hidden className="text-amber" /> : <Circle size={17} aria-hidden className="text-faint" />}</span>
            <div><p className="text-sm font-semibold">{i + 1}. {g.title} <span className="font-mono text-[0.68rem] font-normal text-muted">({state})</span></p><p className="text-xs text-ink-2">{g.text}</p></div>
          </li>
        );
      })}
    </ol>
  );
}

function Rubric({ v, ev, draft, setDraft }: { v: Venture; ev: VentureEvaluation; draft: Record<string, RubricAnswer>; setDraft: (d: Record<string, RubricAnswer>) => void }) {
  const save = useVentureMutation(v.id, (r: Record<string, RubricAnswer>) => getGateway().updateVenture(v.id, { rubric_answers: r, expected_revision: (v as Venture & { revision?: number }).revision } as Partial<Venture>));
  const dirty = JSON.stringify(draft) !== JSON.stringify(v.rubric_answers);
  const r = ev.readiness;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Readiness" value={r.scorable ? r.score : "Not scorable"} sub={r.display} tone={r.scorable ? "amber" : "warn"} />
        <Stat label="Evidence coverage" value={fmtPct(r.coverage, 0)} sub={`threshold ${fmtPct(r.coverage_threshold, 0)}`} />
        <Stat label="Confidence" value={ev.confidence.level} sub={ev.confidence.value ? `composite ${ev.confidence.value}` : ev.confidence.note} tone={ev.confidence.level === "LOW" || ev.confidence.level === "UNKNOWN" ? "warn" : "mineral"} />
        <Stat label="Success probability" value="not computed" sub="No P0 success probability exists by design" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-center">
        <ReadinessRadar r={r} />
        <div className="space-y-2 text-sm text-ink-2">
          <p>The dashed outline is the level each dimension was given. The filled shape is what the rubric actually counts: only dimensions backed by verified or estimated evidence.</p>
          <p>The gap between the two is the evidence still missing. A score appears only once counted dimensions cover {Number(r.coverage_threshold) * 100}% of the weight.</p>
        </div>
      </div>
      <div role="meter" aria-label="Evidence coverage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Number(r.coverage) * 100)} className="relative h-2 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full bg-mineral" style={{ width: `${Number(r.coverage) * 100}%` }} />
        <div aria-hidden className="absolute inset-y-0 w-0.5 bg-amber" style={{ left: `${Number(r.coverage_threshold) * 100}%` }} />
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
        <table className="data-table">
          <caption>Readiness rubric {r.rubric_version}. A dimension counts only with verified or estimated supporting evidence; otherwise it is excluded, never imputed as zero.</caption>
          <thead><tr><th scope="col">Dimension</th><th scope="col" className="num">Weight</th><th scope="col">Level 0 to 4</th><th scope="col">Evidence</th><th scope="col">Counted</th><th scope="col" className="num">Points</th></tr></thead>
          <tbody>
            {r.dimensions.map((d) => (
              <tr key={d.key}>
                <td className="min-w-[12rem]">{d.label}<p className="text-xs text-muted">{d.limitations}</p></td>
                <td className="num">{d.weight}</td>
                <td>
                  <label className="sr-only" htmlFor={`lvl-${d.key}`}>Level for {d.label}</label>
                  <select id={`lvl-${d.key}`} className="field w-20 py-1! text-xs!" value={draft[d.key]?.level ?? ""} onChange={(e) => setDraft({ ...draft, [d.key]: { ...(draft[d.key] ?? { evidence_ids: [] }), level: e.target.value === "" ? null : Number(e.target.value) } })}>
                    <option value="">none</option>{[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </td>
                <td className="text-xs"><div className="flex flex-wrap gap-1">{d.evidence_ids.map((id) => { const c = v.claims.find((x) => x.id === id); return <span key={id} className="inline-flex items-center gap-1 font-mono">{c ? <ClaimStatus state={c.state} compact /> : null}{id}</span>; })}{!d.evidence_ids.length ? <span className="text-muted">none</span> : null}</div></td>
                <td>{d.adequate ? <Pill tone="good">yes</Pill> : <Pill tone="warn">excluded</Pill>}</td>
                <td className="num">{d.points ?? "n/a"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary" disabled={!dirty || save.isPending} onClick={() => save.mutate(draft)}><Save size={15} aria-hidden />Save rubric answers</button>
        <button type="button" className="btn" disabled={!dirty} onClick={() => setDraft(v.rubric_answers)}>Discard what-if</button>
        {dirty ? <span className="text-xs text-unverified">Showing a what-if preview. Nothing is saved until you choose to.</span> : null}
      </div>
    </div>
  );
}

function ExportMenu({ v }: { v: Venture }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const dl = async (fmt: "md" | "json") => {
    setBusy(fmt); setErr(null);
    try {
      const text = await getGateway().exportDossier(v.id, fmt);
      const blob = new Blob([text], { type: fmt === "md" ? "text/markdown" : "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = `${v.id}-dossier.${fmt}`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
  };
  return (
    <div className="flex flex-wrap gap-2" data-print-hide>
      <button type="button" className="btn" onClick={() => dl("md")} disabled={busy !== null}><FileText size={15} aria-hidden />{busy === "md" ? "Preparing" : "Markdown"}</button>
      <button type="button" className="btn" onClick={() => dl("json")} disabled={busy !== null}><FileJson size={15} aria-hidden />{busy === "json" ? "Preparing" : "JSON"}</button>
      <button type="button" className="btn" onClick={() => window.print()}><Printer size={15} aria-hidden />Print / PDF</button>
      {err ? <p role="alert" className="w-full text-xs text-contradicted">{err}</p> : null}
    </div>
  );
}

function Override({ v, ev }: { v: Venture; ev: VentureEvaluation }) {
  const snap = useVentureMutation(v.id, (m?: { decision: string; rationale: string }) => getGateway().snapshotDecision(v.id, m));
  const [msg, setMsg] = useState<string | null>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const rationale = String(f.get("why")).trim();
    if (rationale.length < 5) { setMsg("Write a rationale of at least 5 characters."); return; }
    await snap.mutateAsync({ decision: String(f.get("d")), rationale });
    setMsg("Recorded as user judgment next to the preserved system recommendation.");
  };
  return (
    <div className="space-y-4">
      {v.manual_decision ? (
        <div className="rounded-xl border border-hypothesis/50 bg-hypothesis-soft/30 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold"><UserRound size={15} aria-hidden />User judgment: <DecisionBadge d={v.manual_decision.decision} /></p>
          <p className="mt-1 text-sm text-ink-2">{v.manual_decision.rationale}</p>
          <p className="mt-1 text-xs text-muted">{fmtDate(v.manual_decision.at)}. Not an AI-validated conclusion. System recommendation remains {human(ev.decision.recommendation)}.</p>
        </div>
      ) : null}
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-[12rem_1fr_auto] md:items-end" aria-label="Record user judgment">
        <Field label="Your decision" htmlFor="ov-d"><select id="ov-d" name="d" className="field">{["EXPERIMENT", "BUILD", "PIVOT", "STOP", "INSUFFICIENT_EVIDENCE"].map((d) => <option key={d} value={d}>{human(d)}</option>)}</select></Field>
        <Field label="Rationale" htmlFor="ov-why"><input id="ov-why" name="why" className="field" /></Field>
        <button className="btn" type="submit" disabled={snap.isPending}>Record judgment</button>
      </form>
      <button type="button" className="btn" onClick={() => snap.mutateAsync(undefined).then((d) => setMsg(`Decision snapshot saved (inputs ${d.inputs_hash.slice(0, 12)}).`))}><Download size={15} aria-hidden />Save decision snapshot</button>
      {msg ? <p role="status" className="text-xs text-ink-2">{msg}</p> : null}
    </div>
  );
}

function Inner({ v }: { v: Venture }) {
  const saved = useEvaluation(v.id);
  const { open } = useDrawer();
  const [draft, setDraft] = useState<Record<string, RubricAnswer>>(v.rubric_answers);
  const whatIf = useMemo(() => (JSON.stringify(draft) !== JSON.stringify(v.rubric_answers) ? evaluateVenture({ ...v, rubric_answers: draft }, new Date().getUTCFullYear()) : null), [draft, v]);
  if (saved.isLoading || !saved.data) return <Loading label="Computing decision" />;
  const ev = whatIf ?? saved.data;
  const d = ev.decision;
  const gaps = v.claims.filter((c) => c.material && !["VERIFIED", "ESTIMATED"].includes(c.state));
  const freshness = saved.data.evidence_freshness;
  const history = saved.data.decision_freshness_history;
  const expired = freshness.rows.filter((row) => row.status === "EXPIRED" && row.supports_decision);
  const affected = history?.decisions.filter((item) => item.status === "REVALIDATION_REQUIRED") ?? [];
  const review = ev.review_rounds[ev.review_rounds.length - 1]?.metrics;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-2">Recommendation for <b className="font-semibold text-ink">{v.name}</b></p>
        <div data-print-hide><ExportMenu v={v} /></div>
      </div>
      {whatIf ? <Notice tone="warn" title="What-if preview">This view reflects unsaved rubric changes. Saved recommendation: {human(saved.data.decision.recommendation)}.</Notice> : null}
      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <Card eyebrow={`System recommendation, gate ${d.decision_version}`}>
          <div className="flex flex-wrap items-center gap-3"><DecisionBadge d={d.recommendation} large />{d.hold ? <Pill tone="bad">HOLD</Pill> : null}</div>
          <ul className="mt-5 space-y-3">
            {d.reasons.map((r, i) => (
              <li key={`${r.code}-${i}`} className="rounded-xl border border-line bg-bg-2 p-3 text-sm">
                <p className="font-mono text-xs font-semibold text-amber">{r.code}</p>
                <p className="mt-1 text-ink">{r.text}</p>
                {r.refs.filter(Boolean).length ? <div className="mt-2 flex flex-wrap gap-1.5">{r.refs.filter(Boolean).map((id) => <button key={id} type="button" className="rounded border border-line px-1.5 py-0.5 font-mono text-[0.68rem] hover:border-amber" onClick={() => open({ kind: "claim", id: id!, ventureId: v.id })}>{id}</button>)}</div> : null}
              </li>
            ))}
          </ul>
          <div className="mt-5 rounded-xl border border-mineral/40 p-3 text-sm">
            <p className="eyebrow">Proposed next experiment</p>
            <p className="mt-1 font-semibold">{d.next_experiment?.title ?? "None defined. Define one with a success gate in Validation & Forecasts."}</p>
            {d.next_experiment?.waiting_on?.length ? <p className="mt-1 text-xs text-unverified">Waiting on prerequisites without confirmed evidence: {d.next_experiment.waiting_on.join(", ")}. No planned test is ready yet.</p> : d.next_experiment ? <p className="mt-1 text-xs text-muted">Prerequisites satisfied; chosen by the validation dependency planner.</p> : null}
          </div>
        </Card>
        <Card title="Decision gates" eyebrow="Precedence"><DecisionGateList ev={ev} /></Card>
      </div>
      <Card title="Evidence revalidation">
        <div className="space-y-2 text-sm">
          <p><Pill tone={expired.length ? "bad" : "neutral"}>{human(freshness.decision_status)}</Pill> <span>{expired.length} expired {expired.length === 1 ? "record" : "records"} supporting the current decision.</span></p>
          {history && history.tracked > 0 ? <p>{history.current} of {history.tracked} tracked saved decisions supported by current evidence ({fmtPct(String(history.current / history.tracked), 0)}).</p> : <p>No saved decisions with tracked evidence.</p>}
          {history?.legacy ? <p className="text-muted">{history.legacy} earlier saved decisions have no recorded freshness assessment.</p> : null}
          {affected.length ? <ul className="space-y-1">
            {affected.map((item) => <li key={item.id}><span className="font-mono">{item.id}</span> · {human(item.recommendation)} · Revalidation required ({item.expired_claim_ids.join(", ")})</li>)}
          </ul> : null}
          <Link className="text-amber underline" href={{ pathname: "/research/", query: { venture: v.id, tab: "expiration" } }}>Review evidence deadlines</Link>
        </div>
      </Card>
      <Card title="Readiness rubric" eyebrow="Explainable, not predictive"><Rubric v={v} ev={ev} draft={draft} setDraft={setDraft} /></Card>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Evidence confidence" eyebrow={ev.confidence.version}>
          {ev.confidence.factors.length ? <FactorBars c={ev.confidence} /> : null}
          <table className="data-table"><caption>{ev.confidence.note}</caption><thead><tr><th scope="col">Factor</th><th scope="col" className="num">Weight</th><th scope="col" className="num">Value</th></tr></thead><tbody>{ev.confidence.factors.map((f) => <tr key={f.key}><td>{human(f.key)}</td><td className="num">{f.weight}</td><td className="num">{f.value}</td></tr>)}</tbody></table>
          {!ev.confidence.factors.length ? <p className="text-sm text-muted">UNKNOWN: {ev.confidence.note}</p> : null}
        </Card>
        <Card title="Evidence gaps" eyebrow={`${gaps.length} material claims`}>
          <ul className="space-y-2 text-sm">{gaps.map((c) => <li key={c.id} className="flex gap-2"><ClaimStatus state={c.state} compact /><button type="button" className="text-left hover:text-amber" onClick={() => open({ kind: "claim", id: c.id, ventureId: v.id })}>{c.text}{c.critical ? <span className="ml-1 text-xs text-contradicted">critical</span> : null}</button></li>)}</ul>
        </Card>
        <Card title="Priority risks" eyebrow="Non-overridable flags">
          <ul className="space-y-2 text-sm">
            {v.flags.map((f) => <li key={f.id}><Pill tone={f.critical ? "bad" : "warn"}>{f.critical ? "critical" : f.category}</Pill> <span className="text-ink-2">{f.text}</span></li>)}
            {review ? <li><Pill tone={review.critical_unresolved.length ? "bad" : "neutral"}>review</Pill> <span className="text-ink-2">Board {human(review.status)}; {review.critical_unresolved.length} critical unresolved; coverage {fmtPct(review.coverage_ratio)}.</span></li> : <li className="text-muted">No review round.</li>}
            {ev.economics_summary ? <li><Pill tone={ev.economics_summary.ending_cash.startsWith("-") ? "bad" : "neutral"}>economics</Pill> <span className="text-ink-2">Base unit contribution {ev.economics_summary.unit_contribution}; break-even {ev.economics_summary.break_even_customers ?? "undefined"} customers.</span></li> : null}
          </ul>
        </Card>
      </div>
      <Card title="User judgment" eyebrow="Override is labeled, never AI-validated"><Override v={v} ev={saved.data} /></Card>
      <p className="text-xs text-muted">{APP_MODE === "demo" ? "Demo: computed in your browser with the same deterministic TypeScript engine that is parity-tested against the Python backend." : "Local: computed by the FastAPI engine from versioned PostgreSQL records."} Rubric {ev.readiness.rubric_version}, confidence {ev.confidence.version}, gate {d.decision_version}.</p>
    </div>
  );
}

/** Static heading, rendered into the exported HTML so it paints before the venture data loads. */
export function DecisionHeader() {
  return (
    <SectionHeader eyebrow="07 Decision Room" title="The recommendation and its reasons">
      Deterministic rules combine research coverage, source quality, reviewer dissent, economics and validation evidence. Model prose never sets the score or the decision.
    </SectionHeader>
  );
}

export function DecisionWorkspace() {
  return <WithVenture>{(v) => <Inner key={v.id} v={v} />}</WithVenture>;
}

