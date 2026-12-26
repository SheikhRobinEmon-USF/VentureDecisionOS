"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, GitBranch, Save } from "lucide-react";
import { useMemo, useState } from "react";
import type { DependencyPlan, DependencyState, Venture } from "@vdos/domain";
import { useVentureMutation } from "@/hooks/data";
import { human } from "@/lib/format";
import { getGateway } from "@/lib/gateway-factory";
import { Card, ErrorState, Loading, Notice, Pill, Stat } from "../ui";
import { Meter } from "../viz";

const STATE_TONE: Record<DependencyState, "good" | "bad" | "warn" | "neutral" | "amber"> = {
  SATISFIED: "good", READY: "amber", RUNNING: "neutral", AWAITING_CONFIRMATION: "warn", WAITING: "neutral", BLOCKED: "bad", CLOSED: "bad",
};

const STATE_VAR: Record<DependencyState, string> = {
  SATISFIED: "--state-verified", READY: "--state-estimated", RUNNING: "--state-hypothesis", AWAITING_CONFIRMATION: "--state-unverified", WAITING: "--state-missing", BLOCKED: "--state-contradicted", CLOSED: "--state-contradicted",
};
const NODE_W = 168, NODE_H = 50, COL = 236, ROW = 72, PAD = 8;

/** Layered graph drawn as SVG: columns are stages, arrows point from a prerequisite to the test that needs it. */
function DependencyGraph({ plan }: { plan: DependencyPlan }) {
  const { pos, width, height } = useMemo(() => {
    const cols = new Map<number, string[]>();
    for (const i of plan.items) cols.set(i.stage, [...(cols.get(i.stage) ?? []), i.id]);
    const tallest = Math.max(1, ...[...cols.values()].map((c) => c.length));
    const h = tallest * ROW - (ROW - NODE_H) + PAD * 2;
    const p = new Map<string, { x: number; y: number }>();
    for (const [stage, ids] of cols) {
      const top = (h - (ids.length * ROW - (ROW - NODE_H))) / 2;
      ids.forEach((id, n) => p.set(id, { x: PAD + (stage - 1) * COL, y: top + n * ROW }));
    }
    return { pos: p, width: PAD * 2 + (plan.stages - 1) * COL + NODE_W, height: h };
  }, [plan]);
  const label = `Dependency graph with ${plan.items.length} experiments in ${plan.stages} stage${plan.stages === 1 ? "" : "s"}. ${plan.edges.map(([a, b]) => `${a} before ${b}`).join("; ") || "No dependencies."} The execution order table lists the same information.`;
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-surface-2/40 p-3" tabIndex={0} role="region" aria-label="Scrollable dependency graph">
      <svg role="img" aria-label={label} width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="mx-auto block">
        <defs><marker id="dep-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--color-muted)" /></marker></defs>
        {plan.edges.map(([a, b]) => {
          const s = pos.get(a)!, t = pos.get(b)!;
          const x1 = s.x + NODE_W, y1 = s.y + NODE_H / 2, x2 = t.x - 2, y2 = t.y + NODE_H / 2, mid = (x1 + x2) / 2;
          return <path key={`${a}-${b}`} d={`M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`} fill="none" stroke="var(--color-muted)" strokeWidth={1.5} markerEnd="url(#dep-arrow)" />;
        })}
        {plan.items.map((i) => {
          const p = pos.get(i.id)!, next = plan.next?.id === i.id;
          return (
            <g key={i.id} transform={`translate(${p.x} ${p.y})`}>
              <title>{`${i.title}: ${human(i.state)}, stage ${i.stage}. ${i.reason}`}</title>
              <rect width={NODE_W} height={NODE_H} rx={10} fill="var(--color-surface)" stroke={next ? "var(--color-amber)" : "var(--color-line)"} strokeWidth={next ? 2.5 : 1} />
              <rect x={0} y={0} width={6} height={NODE_H} rx={3} fill={`var(${STATE_VAR[i.state]})`} />
              <text x={16} y={21} fontSize={12} fontWeight={600} fill="var(--color-ink)" fontFamily="var(--font-mono, monospace)">{i.id}</text>
              <text x={16} y={38} fontSize={11} fill={`var(${STATE_VAR[i.state]})`}>{human(i.state)}{next ? " (next)" : ""}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function PrereqEditor({ v, id, current }: { v: Venture; id: string; current: string[] }) {
  const [sel, setSel] = useState<string[]>(current);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = useVentureMutation(v.id, (ids: string[]) => getGateway().updateExperiment(v.id, id, { prerequisite_ids: ids }));
  const others = v.experiments.filter((e) => e.id !== id);
  const dirty = JSON.stringify([...sel].sort()) !== JSON.stringify([...current].sort());
  return (
    <details className="text-xs">
      <summary className="cursor-pointer font-semibold text-amber">Edit prerequisites</summary>
      <fieldset className="mt-2 space-y-1">
        <legend className="sr-only">Prerequisites for {id}</legend>
        {others.map((o) => (
          <label key={o.id} className="flex items-center gap-2"><input type="checkbox" className="h-3.5 w-3.5 accent-[var(--amber)]" checked={sel.includes(o.id)} onChange={(e) => setSel(e.target.checked ? [...sel, o.id] : sel.filter((x) => x !== o.id))} /><span className="font-mono">{o.id}</span> {o.title}</label>
        ))}
        {!others.length ? <p className="text-muted">No other experiments in this venture.</p> : null}
      </fieldset>
      <button type="button" className="btn mt-2 px-2! py-1! text-xs!" disabled={!dirty || save.isPending} onClick={async () => {
        setMsg(null);
        try { await save.mutateAsync(sel); setMsg({ ok: true, text: "Saved. The change is in the audit trail." }); }
        catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); setSel(current); }
      }}><Save size={13} aria-hidden />Save prerequisites</button>
      {msg ? <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "mt-1 text-verified" : "mt-1 text-contradicted"}>{msg.ok ? msg.text : `Not saved: ${msg.text}`}</p> : null}
    </details>
  );
}

export function DependencyPlanCard({ v }: { v: Venture }) {
  // Keyed on the experiments themselves so the plan refreshes after every status or link change.
  const key = JSON.stringify(v.experiments.map((e) => [e.id, e.status, e.outcome_status, e.prerequisite_ids ?? []]));
  const plan = useQuery({ queryKey: ["validation-plan", v.id, key], queryFn: () => getGateway().validationPlan(v.id) });
  return (
    <Card title="Validation dependency planner" eyebrow={<span className="inline-flex items-center gap-1"><GitBranch size={12} aria-hidden />Sequencing</span>}>
      {plan.isLoading ? <Loading label="Planning" /> : plan.isError ? <ErrorState error={plan.error} retry={() => plan.refetch()} /> : plan.data ? <PlanBody v={v} plan={plan.data} /> : null}
    </Card>
  );
}

function PlanBody({ v, plan }: { v: Venture; plan: DependencyPlan }) {
  const k = plan.kpi;
  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-2">{plan.rule} A test cannot start, or record a result, until every prerequisite has that evidence. Circular links are refused.</p>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_repeat(2,minmax(0,1fr))]">
        <div className="rounded-xl border border-amber/50 bg-amber-soft/30 p-3.5">
          <p className="eyebrow">Next eligible activity</p>
          {plan.next ? (
            <p className="mt-1 flex items-start gap-2 text-sm"><ArrowRight size={16} aria-hidden className="mt-0.5 shrink-0 text-amber" /><span><b className="text-ink">{plan.next.title}</b> <span className="font-mono text-xs text-muted">{plan.next.id}, stage {plan.next.stage}</span></span></p>
          ) : <p className="mt-1 text-sm text-ink-2">{plan.items.length ? "Nothing is ready: every remaining test is waiting, running, blocked or closed." : "No experiments yet."}</p>}
          {plan.ready.length > 1 ? <p className="mt-1 text-xs text-muted">Also ready: {plan.ready.filter((r) => r !== plan.next?.id).join(", ")}</p> : null}
        </div>
        <Stat label="Execution order" value={`${plan.items.length} tests`} sub={`${plan.stages} stage${plan.stages === 1 ? "" : "s"}, ${plan.edges.length} link${plan.edges.length === 1 ? "" : "s"}`} />
        <Stat label="Started with prerequisites met" value={k.ratio === null ? "n/a" : `${k.with_prerequisites_satisfied} of ${k.recorded}`} sub={k.executed ? `${k.executed} executed; ${k.unrecorded} started before start checks were recorded` : "no test has started yet"} tone="mineral" />
      </div>
      {k.ratio !== null ? <Meter label="Executed with prerequisites satisfied" value={k.ratio} limit="1" limitLabel="Share of recorded starts whose prerequisites had confirmed evidence. Starts without a record are not counted as satisfied." /> : null}
      {plan.items.length ? <DependencyGraph plan={plan} /> : null}
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
        <table className="data-table">
          <caption>Execution order ({plan.planner_version}): every test appears after all of its prerequisites; ties follow the experiment log.</caption>
          <thead><tr><th scope="col" className="num">Step</th><th scope="col" className="num">Stage</th><th scope="col">Experiment</th><th scope="col">State</th><th scope="col">Needs</th><th scope="col"><span className="sr-only">Edit</span></th></tr></thead>
          <tbody>
            {plan.items.map((i, n) => (
              <tr key={i.id}>
                <td className="num">{n + 1}</td>
                <td className="num">{i.stage}</td>
                <td className="min-w-[14rem]"><p className="font-semibold text-ink">{i.title}</p><p className="font-mono text-[0.68rem] text-muted">{i.id} / {i.status}{i.outcome_status ? ` / ${i.outcome_status}` : ""}{i.hypothesis ? ` / tests ${i.hypothesis}` : ""}</p></td>
                <td className="min-w-[12rem]"><Pill tone={STATE_TONE[i.state]}>{human(i.state)}</Pill><p className="mt-1 text-xs text-ink-2">{i.reason}</p></td>
                <td className="font-mono text-xs">{i.prerequisite_ids.length ? i.prerequisite_ids.map((p) => <span key={p} className={i.unmet_prerequisite_ids.includes(p) ? "block text-unverified" : "block text-verified"}>{p}{i.unmet_prerequisite_ids.includes(p) ? " (unmet)" : " (met)"}</span>) : <span className="text-muted">none</span>}</td>
                <td><PrereqEditor key={i.prerequisite_ids.join(",")} v={v} id={i.id} current={i.prerequisite_ids} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!plan.items.length ? <Notice tone="info" title="No experiments yet">Define experiments above, then link the ones that depend on others.</Notice> : null}
    </div>
  );
}
