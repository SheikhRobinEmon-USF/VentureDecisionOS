"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Lock, LockKeyhole, Pencil, Plus, Wallet } from "lucide-react";
import { useState, type FormEvent } from "react";
import { forecastState, verifyChain, type Forecast, type Venture } from "@vdos/domain";
import { useVentureMutation } from "@/hooks/data";
import { APP_MODE } from "@/lib/config";
import { fmtDate, human } from "@/lib/format";
import { getGateway } from "@/lib/gateway-factory";
import type { EventInput, ExperimentInput, LockInput } from "@/lib/gateway";
import { WithVenture } from "../page";
import { DependencyPlanCard } from "./dependency-plan";
import { ForecastLine } from "../viz";
import { Card, EmptyState, Field, LabelTag, Notice, Pill, SectionHeader, cx } from "../ui";

const OUTCOME_LEGEND: [string, string][] = [["CONFIRMED", "Verified with the stated evidence standard"], ["SELF_REPORTED", "Reported without independent evidence"], ["DISPUTED", "Conflicting evidence"], ["PENDING", "Deadline not reached"], ["EXPIRED", "Deadline passed, event did not occur"], ["MISSING", "Deadline passed, no follow-up recorded"]];
const tone = (s: string) => (s === "CONFIRMED" ? "good" : s === "DISPUTED" || s === "EXPIRED" ? "bad" : s === "MISSING" || s === "SELF_REPORTED" ? "warn" : "neutral") as "good" | "bad" | "warn" | "neutral";
const today = () => new Date().toISOString().slice(0, 10);

function Experiments({ v }: { v: Venture }) {
  const update = useVentureMutation(v.id, (a: { id: string; patch: Record<string, string> }) => getGateway().updateExperiment(v.id, a.id, a.patch));
  const create = useVentureMutation(v.id, (e: ExperimentInput) => getGateway().createExperiment(v.id, e));
  const [err, setErr] = useState<string | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);
  const change = (id: string, patch: Record<string, string>) => {
    setStatusErr(null);
    update.mutate({ id, patch }, { onError: (x) => setStatusErr(x instanceof Error ? x.message : String(x)) });
  };
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get("title")).trim(), method = String(f.get("method")).trim(), metric = String(f.get("metric")).trim(), denominator = String(f.get("denominator")).trim();
    const success = String(f.get("success")).trim(), failure = String(f.get("failure")).trim();
    if (title.length < 3 || method.length < 3 || metric.length < 2 || denominator.length < 2) { setErr("Title, method, metric and denominator are required."); return; }
    const status = success ? "PLANNED" : "PROPOSED";
    setErr(null);
    const prerequisite_ids = f.getAll("prereq").map(String);
    try { await create.mutateAsync({ title, method, metric, denominator, hypothesis: String(f.get("hypothesis")), success_gate: success || null, failure_gate: failure || null, status, prerequisite_ids }); e.currentTarget.reset(); }
    catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
  };
  return (
    <div className="space-y-5">
      {v.experiments.length ? (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
          <table className="data-table">
            <caption>Manual experiment log. Recording only: no outreach, survey or ad automation exists in this product.</caption>
            <thead><tr><th scope="col">Experiment</th><th scope="col">Measure</th><th scope="col">Gates</th><th scope="col">Status</th><th scope="col">Outcome evidence</th></tr></thead>
            <tbody>
              {v.experiments.map((x) => (
                <tr key={x.id}>
                  <td className="min-w-[14rem]"><p className="font-semibold">{x.title}</p><p className="text-xs text-ink-2">{x.method}</p><p className="mt-1 font-mono text-[0.68rem] text-muted">tests {x.hypothesis || "n/a"}{x.prerequisite_ids?.length ? ` / needs ${x.prerequisite_ids.join(", ")}` : ""}</p></td>
                  <td className="text-xs">{x.metric}<br /><span className="text-muted">of {x.denominator}</span></td>
                  <td className="text-xs"><span className="text-verified">pass: {x.success_gate ?? "not defined"}</span><br /><span className="text-contradicted">fail: {x.failure_gate ?? "not defined"}</span></td>
                  <td>
                    <label className="sr-only" htmlFor={`st-${x.id}`}>Status for {x.title}</label>
                    <select id={`st-${x.id}`} className="field py-1! text-xs!" value={x.status} onChange={(e) => change(x.id, { status: e.target.value })}>
                      {["PROPOSED", "PLANNED", "RUNNING", "SUCCEEDED", "FAILED", "INCONCLUSIVE", "ABANDONED"].map((s) => <option key={s} value={s} disabled={s === "PLANNED" && !x.success_gate}>{human(s)}</option>)}
                    </select>
                  </td>
                  <td>
                    <label className="sr-only" htmlFor={`os-${x.id}`}>Outcome status for {x.title}</label>
                    <select id={`os-${x.id}`} className="field py-1! text-xs!" value={x.outcome_status ?? ""} onChange={(e) => change(x.id, { outcome_status: e.target.value })}>
                      <option value="">none</option>{OUTCOME_LEGEND.map(([s]) => <option key={s} value={s}>{human(s)}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <EmptyState title="No experiments yet" />}
      {statusErr ? <Notice tone="bad" title="Status not changed">{statusErr}</Notice> : null}
      <details className="rounded-xl border border-line p-4">
        <summary className="cursor-pointer text-sm font-semibold text-amber">Define a new experiment</summary>
        <form onSubmit={submit} className="mt-4 grid gap-3 md:grid-cols-2" aria-label="New experiment">
          <Field label="Title" htmlFor="x-title"><input id="x-title" name="title" className="field" /></Field>
          <Field label="Hypothesis claim ID" htmlFor="x-h"><select id="x-h" name="hypothesis" className="field">{v.claims.filter((c) => c.state === "HYPOTHESIS").map((c) => <option key={c.id} value={c.id}>{c.id}: {c.text.slice(0, 60)}</option>)}</select></Field>
          <div className="md:col-span-2"><Field label="Method (manual recording)" htmlFor="x-m"><textarea id="x-m" name="method" rows={2} className="field" /></Field></div>
          <Field label="Metric" htmlFor="x-metric"><input id="x-metric" name="metric" className="field" /></Field>
          <Field label="Denominator" htmlFor="x-den"><input id="x-den" name="denominator" className="field" /></Field>
          <Field label="Success gate" htmlFor="x-s" hint="Required to mark the experiment PLANNED (a viable test)."><input id="x-s" name="success" className="field" /></Field>
          <Field label="Failure gate" htmlFor="x-f"><input id="x-f" name="failure" className="field" /></Field>
          {v.experiments.length ? (
            <fieldset className="md:col-span-2">
              <legend className="mb-1.5 text-xs font-semibold text-ink-2">Prerequisites (tests that must succeed with a confirmed outcome first)</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                {v.experiments.map((x) => <label key={x.id} className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="prereq" value={x.id} className="h-4 w-4 accent-[var(--amber)]" />{x.title}</label>)}
              </div>
            </fieldset>
          ) : null}
          <div className="md:col-span-2"><button className="btn btn-primary" type="submit"><Plus size={15} aria-hidden />Add experiment</button></div>
          {err ? <div className="md:col-span-2"><Notice tone="bad" title="Not saved">{err}</Notice></div> : null}
        </form>
      </details>
    </div>
  );
}

function ForecastVersionTimeline({ f }: { f: Forecast }) {
  const chain = useQuery({ queryKey: ["chain", f.event.id, f.versions.length], queryFn: () => verifyChain(f.versions) });
  return (
    <div>
      <div className="mb-3 flex items-center gap-2 text-xs">
        <LockKeyhole size={14} aria-hidden className={chain.data?.valid ? "text-verified" : "text-contradicted"} />
        {chain.data ? (chain.data.valid ? <span className="text-verified">Hash chain verified in your browser ({f.versions.length} version{f.versions.length === 1 ? "" : "s"})</span> : <span className="text-contradicted">Hash chain broken at version {chain.data.broken_at}</span>) : "Verifying hash chain"}
      </div>
      <ol className="relative space-y-4 border-l border-line pl-5">
        {f.versions.map((ver) => (
          <li key={ver.version_hash} className="relative">
            <span aria-hidden className="absolute top-1.5 -left-[1.6rem] h-2.5 w-2.5 rounded-full border-2 border-amber bg-bg" />
            <div className="flex flex-wrap items-center gap-2"><b>Version {ver.version_number}</b><Pill tone="amber"><Lock size={11} aria-hidden />locked</Pill><span className="font-mono text-xs text-muted">{fmtDate(ver.locked_at)} by {ver.created_by}</span></div>
            <p className="mt-1 text-sm text-ink-2">{ver.rationale || "No rationale recorded."}</p>
            <p className="mt-1 text-xs">Probability: <span className="font-mono">{ver.probability ?? "not entered"}</span> <span className="font-mono text-unverified">{ver.calibration}</span>{ver.confidence_label ? <span className="text-muted"> / confidence {ver.confidence_label}</span> : null}</p>
            {ver.assumptions.length ? <p className="text-xs text-muted">Assumptions: {ver.assumptions.join("; ")}</p> : null}
            <p className="mt-1 font-mono text-[0.65rem] break-all text-faint">hash {ver.version_hash}{ver.previous_version_hash ? ` / prev ${ver.previous_version_hash.slice(0, 16)}` : ""} / snapshot {ver.evidence_snapshot_id ?? "none"}</p>
          </li>
        ))}
        {!f.versions.length ? <li className="text-sm text-muted">No version locked yet.</li> : null}
      </ol>
    </div>
  );
}

function ForecastCard({ v, f }: { v: Venture; f: Forecast }) {
  const lock = useVentureMutation(v.id, (l: LockInput) => getGateway().lockForecast(f.event.id, l));
  const out = useVentureMutation(v.id, (o: { status: string; note: string; evidence: string; illustrative: boolean }) => getGateway().recordOutcome(f.event.id, o));
  const [msg, setMsg] = useState<{ tone: "info" | "bad" | "lock"; title: string; text: string } | null>(null);
  const state = forecastState(f.event, f.outcomes, today());
  const latest = f.versions[f.versions.length - 1];
  const tryMutate = async () => {
    try { await getGateway().mutateForecast(f.event.id, latest.version_hash); setMsg({ tone: "bad", title: "Unexpected", text: "The mutation was not rejected." }); }
    catch (e) { setMsg({ tone: "lock", title: "Rejected: locked versions are append-only", text: e instanceof Error ? e.message : String(e) }); }
  };
  const onLock = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const p = String(fd.get("p")).trim();
    if (p && !/^(0(\.\d+)?|1(\.0+)?)$/.test(p)) { setMsg({ tone: "bad", title: "Invalid probability", text: "Enter a value between 0 and 1, or leave it empty for a qualitative forecast." }); return; }
    try {
      const ver = await lock.mutateAsync({ probability: p || null, confidence_label: (String(fd.get("conf")) || null) as LockInput["confidence_label"], rationale: String(fd.get("why")), assumptions: String(fd.get("assume")).split("\n").map((s) => s.trim()).filter(Boolean), evidence_snapshot_id: latest?.evidence_snapshot_id ?? null });
      setMsg({ tone: "info", title: `Locked version ${ver.version_number}`, text: "Earlier versions remain inspectable and unchanged." });
      e.currentTarget.reset();
    } catch (x) { setMsg({ tone: "bad", title: "Not locked", text: x instanceof Error ? x.message : String(x) }); }
  };
  const onOutcome = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try { await out.mutateAsync({ status: String(fd.get("status")), note: String(fd.get("note")), evidence: String(fd.get("evidence")), illustrative: true }); setMsg({ tone: "info", title: "Outcome recorded", text: "Stored as a separate record. The locked forecast content did not change." }); }
    catch (x) { setMsg({ tone: "bad", title: "Not recorded", text: x instanceof Error ? x.message : String(x) }); }
  };
  return (
    <article className="card p-5">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div><p className="eyebrow">Event {f.event.id}</p><h3 className="font-display text-lg font-semibold">{f.event.title}</h3></div>
        <Pill tone={tone(state)}>{human(state)}</Pill>
      </header>
      <dl className="mb-5 grid gap-x-6 gap-y-2 text-sm md:grid-cols-2">
        {([["Outcome definition", f.event.outcome_definition], ["Denominator", f.event.denominator], ["Window", `${f.event.start_date} to ${f.event.deadline} (${f.event.geography})`], ["Evaluator", f.event.evaluator], ["Evidence standard", f.event.evidence_standard]] as const).map(([k, val]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="text-ink">{val}</dd></div>)}
      </dl>
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-4">
          {f.versions.length ? <div><p className="eyebrow mb-1">Probability by locked version (uncalibrated)</p><ForecastLine versions={f.versions} /></div> : null}
          <ForecastVersionTimeline f={f} />
        </div>
        <div className="space-y-4">
          <div>
            <p className="eyebrow mb-2">Outcomes (separate records)</p>
            {f.outcomes.length ? <ul className="space-y-2">{f.outcomes.map((o) => <li key={o.id} className="text-sm"><Pill tone={tone(o.status)}>{human(o.status)}</Pill> <span className="font-mono text-xs text-muted">{fmtDate(o.recorded_at)}</span>{o.illustrative ? <span className="ml-1"><LabelTag label="SIMULATED" /></span> : null}<p className="text-xs text-ink-2">{o.note}{o.evidence ? ` Evidence: ${o.evidence}` : ""}</p></li>)}</ul> : <p className="text-sm text-muted">No outcome recorded. {state === "MISSING" ? "The deadline has passed: follow-up is missing." : "Pending until the deadline."}</p>}
          </div>
          {latest ? <button type="button" className="btn" onClick={tryMutate}><Pencil size={14} aria-hidden />Try to edit version {latest.version_number}</button> : null}
          {msg ? <Notice tone={msg.tone} title={msg.title}>{msg.text}</Notice> : null}
        </div>
      </div>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <details className="rounded-xl border border-line p-4">
          <summary className="cursor-pointer text-sm font-semibold text-amber">Lock a successor version</summary>
          <form onSubmit={onLock} className="mt-3 space-y-3" aria-label="Lock successor version">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Probability (optional, UNCALIBRATED)" htmlFor={`p-${f.event.id}`}><input id={`p-${f.event.id}`} name="p" className="field font-mono" inputMode="decimal" placeholder="0.25" /></Field>
              <Field label="Confidence" htmlFor={`c-${f.event.id}`}><select id={`c-${f.event.id}`} name="conf" className="field"><option value="">none</option><option>LOW</option><option>MEDIUM</option><option>HIGH</option></select></Field>
            </div>
            <Field label="Rationale" htmlFor={`w-${f.event.id}`}><textarea id={`w-${f.event.id}`} name="why" rows={2} className="field" /></Field>
            <Field label="Assumptions (one per line)" htmlFor={`a-${f.event.id}`}><textarea id={`a-${f.event.id}`} name="assume" rows={2} className="field" /></Field>
            <button className="btn btn-primary" type="submit"><Lock size={14} aria-hidden />Lock version {f.versions.length + 1}</button>
          </form>
        </details>
        <details className="rounded-xl border border-line p-4">
          <summary className="cursor-pointer text-sm font-semibold text-amber">Record an outcome</summary>
          <form onSubmit={onOutcome} className="mt-3 space-y-3" aria-label="Record outcome">
            <Field label="Status" htmlFor={`s-${f.event.id}`}><select id={`s-${f.event.id}`} name="status" className="field" defaultValue="PENDING">{OUTCOME_LEGEND.map(([s]) => <option key={s} value={s}>{human(s)}</option>)}</select></Field>
            <Field label="Note" htmlFor={`n-${f.event.id}`}><textarea id={`n-${f.event.id}`} name="note" rows={2} className="field" defaultValue="Illustrative entry on fictional data." /></Field>
            <Field label="Supporting evidence" htmlFor={`e-${f.event.id}`}><input id={`e-${f.event.id}`} name="evidence" className="field" /></Field>
            <p className="text-xs text-muted">{APP_MODE === "demo" ? "Demo outcomes are always labeled illustrative, never observed production evidence." : "Outcomes are stored as separate append-only records."}</p>
            <button className="btn" type="submit">Record outcome</button>
          </form>
        </details>
      </div>
    </article>
  );
}

function NewEvent({ v }: { v: Venture }) {
  const create = useVentureMutation(v.id, (e: EventInput) => getGateway().createEvent(v.id, e));
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const ev: EventInput = { title: String(f.get("title")).trim(), outcome_definition: String(f.get("def")).trim(), denominator: String(f.get("den")).trim(), geography: String(f.get("geo")) as "US" | "BD", start_date: String(f.get("start")), deadline: String(f.get("deadline")), evaluator: String(f.get("eval")).trim(), evidence_standard: String(f.get("std")).trim() };
    if (Object.values(ev).some((x) => !x)) { setErr("Every field is required: an event must be observable and date-bounded."); return; }
    if (ev.deadline < ev.start_date) { setErr("The deadline must be on or after the start date."); return; }
    setErr(null);
    try { await create.mutateAsync(ev); e.currentTarget.reset(); } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
  };
  return (
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-2" aria-label="Define observable event">
      <Field label="Event title" htmlFor="ev-title"><input id="ev-title" name="title" className="field" defaultValue="Demand validation" /></Field>
      <Field label="Outcome definition" htmlFor="ev-def"><input id="ev-def" name="def" className="field" defaultValue=">= 10 accepted paid pilot offers" /></Field>
      <Field label="Denominator" htmlFor="ev-den"><input id="ev-den" name="den" className="field" defaultValue="written offers sent" /></Field>
      <Field label="Geography" htmlFor="ev-geo"><select id="ev-geo" name="geo" className="field" defaultValue={v.primary_country}><option>US</option><option>BD</option></select></Field>
      <Field label="Observation start" htmlFor="ev-start"><input id="ev-start" name="start" type="date" className="field" /></Field>
      <Field label="Deadline" htmlFor="ev-deadline"><input id="ev-deadline" name="deadline" type="date" className="field" /></Field>
      <Field label="Evaluator" htmlFor="ev-eval"><input id="ev-eval" name="eval" className="field" defaultValue="founder (manual record)" /></Field>
      <Field label="Acceptable evidence" htmlFor="ev-std"><input id="ev-std" name="std" className="field" defaultValue="signed acceptance stored locally" /></Field>
      <div className="md:col-span-2"><button className="btn btn-primary" type="submit"><Plus size={15} aria-hidden />Define event</button></div>
      {err ? <div className="md:col-span-2"><Notice tone="bad" title="Not saved">{err}</Notice></div> : null}
    </form>
  );
}

/** Static heading, rendered into the exported HTML so it paints before the venture data loads. */
export function ValidationHeader() {
  return (
    <SectionHeader eyebrow="06 Validation & Forecasts" title="Define the test before you see the result" actions={<Link href="/validation/budget/" className="btn"><Wallet size={15} aria-hidden />Plan research budget across ventures</Link>}>
      Experiments are recorded manually. Forecasts are locked, hash-chained and append-only; new information creates a successor version. Probabilities are UNCALIBRATED by design.
    </SectionHeader>
  );
}

export function ValidationWorkspace() {
  return (
    <WithVenture>
      {(v) => (
        <div className="space-y-6">
          <Card title="Experiment log" eyebrow="Manual"><Experiments v={v} /></Card>
          <DependencyPlanCard v={v} />
          <div className="space-y-4">{v.forecasts.map((f) => <ForecastCard key={f.event.id} v={v} f={f} />)}</div>
          <Card title="Define an observable event" eyebrow="Journey D"><NewEvent v={v} /></Card>
          <Card title="Outcome status legend">
            <ul className="grid gap-2 md:grid-cols-3">{OUTCOME_LEGEND.map(([s, d]) => <li key={s} className={cx("flex items-start gap-2 text-sm")}><Pill tone={tone(s)}>{human(s)}</Pill><span className="text-ink-2">{d}</span></li>)}</ul>
            <p className="mt-3 text-xs text-muted">Labeling forecasts CALIBRATED is disabled until a separately approved validation protocol shows adequate sample size, baseline superiority, stable calibration, no leakage and complete follow-up.</p>
          </Card>
        </div>
      )}
    </WithVenture>
  );
}
