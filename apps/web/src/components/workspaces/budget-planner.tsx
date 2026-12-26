"use client";
import { keepPreviousData, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyPlus, FlaskConical, History, Save, Trash2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import type { BudgetPlan, BudgetRequest, CandidateTest, Venture } from "@vdos/domain";
import { useVentureList } from "@/hooks/data";
import { BUDGET_EXAMPLE } from "@/lib/budget-example";
import { APP_MODE } from "@/lib/config";
import { fmtDate, fmtMoney, fmtNum, human } from "@/lib/format";
import { getGateway } from "@/lib/gateway-factory";
import type { SavedBudgetPlan } from "@/lib/gateway";
import { useDrawer } from "@/providers/app-providers";
import { axisStyle, baseOption, EChart, type ChartTokens } from "../chart";
import { Card, ClaimStatus, EmptyState, Field, LabelTag, Loading, Notice, Pill, SectionHeader, Stat, cx } from "../ui";
import { Meter } from "../viz";

const MAX_VENTURES = 5;
const SUPPORTED = ["VERIFIED", "ESTIMATED"];
type Row = CandidateTest;

/** One suggested test per uncertain key assumption (critical, material, not supported, or evidence expired). */
function suggestions(v: Venture, expired: Set<string>): Row[] {
  return v.claims
    .filter((c) => c.material && c.critical && (!SUPPORTED.includes(c.state) || expired.has(c.id)))
    .map((c) => {
      const exp = v.experiments.find((e) => e.hypothesis === c.id);
      return {
        id: c.id, venture_id: v.id, claim_id: c.id, experiment_id: exp?.id ?? null,
        title: exp?.title ?? (expired.has(c.id) ? `Revalidate: ${clip(c.text)}` : `Test: ${clip(c.text)}`),
        cost: "", effort_hours: "", value_score: "",
      };
    });
}

/** Shorten at a word boundary so suggested titles never end mid-word. */
function clip(text: string, max = 64): string {
  const t = text.replace(/\s*\(simulated[^)]*\)\.?$/i, "").replace(/\.$/, "");
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 20 ? cut.lastIndexOf(" ") : max)}…`;
}

const complete = (r: Row) => r.cost.trim() !== "" && r.effort_hours.trim() !== "" && r.value_score.trim() !== "";
const CODE_TONE: Record<string, "good" | "bad" | "warn" | "neutral"> = { SELECTED: "good", NOT_IN_BEST_COMBINATION: "warn", DUPLICATE_ASSUMPTION: "neutral", ASSUMPTION_SUPPORTED: "neutral", EXCEEDS_LIMIT_ALONE: "bad", INVALID: "bad" };

function ScoreBars({ plan }: { plan: BudgetPlan }) {
  const rows = useMemo(() => [...plan.selected, ...plan.excluded].filter((r) => r.value_score !== null).sort((a, b) => Number(b.value_score) - Number(a.value_score) || (a.id < b.id ? -1 : 1)), [plan]);
  const option = useCallback((t: ChartTokens) => ({
    ...baseOption(t),
    tooltip: { ...baseOption(t).tooltip, trigger: "item", formatter: (p: { dataIndex: number }) => { const r = rows[p.dataIndex]; return `<b>${r.title}</b><br/>${r.venture_name ?? r.venture_id}, ${r.claim_id}<br/>score ${r.value_score}, ${r.cost} ${plan.currency}, ${r.effort_hours} h<br/>${r.code === "SELECTED" ? "selected" : human(r.code)}`; } },
    grid: { left: 8, right: 48, top: 4, bottom: 4, containLabel: true },
    xAxis: { type: "value", min: 0, max: 100, ...axisStyle(t) },
    yAxis: { type: "category", inverse: true, data: rows.map((r) => r.id), ...axisStyle(t), splitLine: { show: false }, axisLabel: { color: t.ink, fontSize: 11, fontFamily: "JetBrains Mono Variable, monospace" } },
    series: [{
      type: "bar", barMaxWidth: 14, data: rows.map((r) => ({ value: Number(r.value_score), itemStyle: { color: r.code === "SELECTED" ? t.series[0] : t.axis, borderRadius: [0, 4, 4, 0] } })),
      label: { show: true, position: "right", color: t.ink, fontSize: 10, fontFamily: "JetBrains Mono Variable, monospace", formatter: (p: { dataIndex: number }) => (rows[p.dataIndex].code === "SELECTED" ? `${rows[p.dataIndex].value_score} selected` : rows[p.dataIndex].value_score ?? "") },
    }],
  }), [rows, plan.currency]);
  if (!rows.length) return <p className="text-sm text-muted">No priced tests yet.</p>;
  return <EChart option={option} height={Math.max(140, rows.length * 30 + 30)} label={`Information-value score per candidate test; selected tests are highlighted: ${rows.map((r) => `${r.id} ${r.value_score}${r.code === "SELECTED" ? " selected" : ""}`).join(", ")}.`} />;
}

function PlanResult({ plan, ventures }: { plan: BudgetPlan; ventures: Record<string, Venture | undefined> }) {
  const { open } = useDrawer();
  const money = (v: string | null) => (v === null ? "invalid" : fmtMoney(v, plan.currency, 2));
  const share = (used: string, limit: string) => (Number(limit) > 0 ? String(Number(used) / Number(limit)) : Number(used) > 0 ? "1" : "0");
  return (
    <div className="space-y-6" aria-live="polite">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total value score" value={fmtNum(plan.totals.value_score, 2)} sub="sum of your relative scores, not a return" tone="amber" />
        <Stat label="Cost used" value={money(plan.totals.cost)} sub={`of ${money(plan.limits.cost)}, ${money(plan.remaining.cost)} left`} />
        <Stat label="Effort used" value={`${fmtNum(plan.totals.effort_hours, 2)} h`} sub={`of ${fmtNum(plan.limits.effort_hours, 2)} h, ${fmtNum(plan.remaining.effort_hours, 2)} h left`} />
        <Stat label="Key assumptions covered" value={`${plan.coverage.covered} of ${plan.coverage.key_assumptions}`} sub="critical, material and still uncertain" tone="mineral" />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Meter label="Budget used" value={share(plan.totals.cost, plan.limits.cost)} limit="1" limitLabel="Amber tick: the cost limit. The plan never crosses it." />
        <Meter label="Effort used" value={share(plan.totals.effort_hours, plan.limits.effort_hours)} limit="1" limitLabel="Amber tick: the effort limit. The plan never crosses it." />
      </div>
      <Card title="Recommended tests" eyebrow={`${plan.selected.length} selected across ${plan.totals.ventures_covered} venture${plan.totals.ventures_covered === 1 ? "" : "s"}`}>
        {plan.selected.length ? (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
            <table className="data-table">
              <caption>Tests that fit both limits with the highest total score. Each links to the assumption it tests and that claim&apos;s evidence.</caption>
              <thead><tr><th scope="col">Test</th><th scope="col">Venture</th><th scope="col">Assumption</th><th scope="col" className="num">Cost</th><th scope="col" className="num">Hours</th><th scope="col" className="num">Score</th></tr></thead>
              <tbody>
                {plan.selected.map((s) => (
                  <tr key={s.id}>
                    <td className="min-w-[12rem]"><p className="font-semibold text-ink">{s.title}</p><p className="font-mono text-[0.68rem] text-muted">{s.id}{s.experiment_id ? ` / experiment ${s.experiment_id}` : ""}</p>{s.reasons.map((r) => <p key={r} className="text-xs text-unverified">{r}</p>)}</td>
                    <td className="text-sm">{s.venture_name ?? s.venture_id}</td>
                    <td className="min-w-[14rem] text-sm">
                      <div className="flex items-start gap-2">{s.claim_state ? <ClaimStatus state={s.claim_state} compact /> : null}
                        <button type="button" className="text-left hover:text-amber" onClick={() => s.claim_id && s.venture_id && open({ kind: "claim", id: s.claim_id, ventureId: s.venture_id })}>{s.claim_text}</button></div>
                      <p className="mt-1 font-mono text-[0.68rem] text-muted">{s.claim_id}{s.evidence_ids.length ? ` / evidence ${s.evidence_ids.join(", ")}` : " / no evidence yet"}</p>
                    </td>
                    <td className="num">{money(s.cost)}</td><td className="num">{fmtNum(s.effort_hours, 2)}</td><td className="num">{fmtNum(s.value_score, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="Nothing fits yet">Raise a limit, lower a test&apos;s cost or effort, or price more tests.</EmptyState>}
      </Card>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title="Score by test" eyebrow="Selected highlighted"><ScoreBars plan={plan} /></Card>
        <Card title="Not selected, and why" eyebrow={`${plan.excluded.length} tests`}>
          {plan.excluded.length ? (
            <ul className="space-y-2.5">
              {plan.excluded.map((x) => (
                <li key={x.id} className="text-sm">
                  <div className="flex flex-wrap items-center gap-2"><Pill tone={CODE_TONE[x.code] ?? "neutral"}>{human(x.code)}</Pill><span className="font-semibold text-ink">{x.title}</span><span className="font-mono text-[0.68rem] text-muted">{x.id}</span></div>
                  <ul className="mt-0.5 list-disc pl-5 text-xs text-ink-2">{x.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">Every priced test was selected.</p>}
        </Card>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Key assumptions" eyebrow="Coverage">
          <ul className="space-y-1.5 text-sm">
            {plan.coverage.items.map((i) => (
              <li key={`${i.venture_id}-${i.claim_id}`} className="flex items-start gap-2">
                <span className={cx("mt-1.5 h-2 w-2 shrink-0 rounded-full", i.covered_by ? "bg-[var(--state-verified)]" : "bg-[var(--state-missing)]")} aria-hidden />
                <span><b className="text-ink">{i.venture_name}</b> <span className="font-mono text-[0.68rem] text-muted">{i.claim_id}</span> {i.text} <span className="text-xs text-muted">{i.covered_by ? `(covered by ${i.covered_by})` : "(not covered)"}</span></span>
              </li>
            ))}
            {!plan.coverage.items.length ? <li className="text-muted">No uncertain key assumptions in the selected ventures.</li> : null}
          </ul>
        </Card>
        <Card title="How this was chosen" eyebrow={plan.planner_version}>
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
            <li>Every combination of the {plan.combinations.eligible_tests} eligible tests was checked ({fmtNum(String(plan.combinations.searched), 0)} combinations, {fmtNum(String(plan.combinations.feasible_evaluated), 0)} within both limits), so this is the best feasible set for your scores.</li>
            <li>At most one test per assumption, so an assumption is never counted twice.</li>
            <li>Ties are broken by: {plan.tie_break.join(", then ")}.</li>
            <li>One currency ({plan.currency}); costs are not converted.</li>
            <li>{plan.note}</li>
          </ul>
          <ul className="mt-3 space-y-1 text-xs text-muted">{plan.per_venture.map((p) => <li key={p.venture_id}>{p.venture_name}: {p.selected} {p.selected === 1 ? "test" : "tests"}, {money(p.cost)}, {fmtNum(p.effort_hours, 2)} h. Latest decision snapshot: <span className="font-mono">{p.latest_decision_id ?? "none yet"}</span>{ventures[p.venture_id] ? null : " (venture since deleted)"}</li>)}</ul>
        </Card>
      </div>
    </div>
  );
}

function SavedPlans({ onLoad }: { onLoad: (p: SavedBudgetPlan) => void }) {
  const plans = useQuery({ queryKey: ["budget-plans"], queryFn: () => getGateway().listResearchBudgets() });
  if (plans.isLoading) return <Loading label="Loading saved plans" />;
  if (!plans.data?.length) return <p className="text-sm text-muted">No saved plans yet. Saving keeps an immutable copy; a new budget is saved as a new plan.</p>;
  return (
    <ol className="space-y-2">
      {plans.data.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3 text-sm">
          <div className="min-w-0">
            <p className="font-semibold text-ink">{p.label}</p>
            <p className="text-xs text-ink-2">{fmtDate(p.created_at)}: {p.result.selected.length} tests, {fmtMoney(p.result.totals.cost, p.result.currency, 2)} of {fmtMoney(p.result.limits.cost, p.result.currency, 2)}, {fmtNum(p.result.totals.effort_hours, 2)} of {fmtNum(p.result.limits.effort_hours, 2)} h, score {fmtNum(p.result.totals.value_score, 2)}</p>
            <p className="font-mono text-[0.65rem] text-faint">{p.id} / inputs {p.inputs_hash.slice(0, 12)} / selected {p.result.selected.map((s) => s.id).join(", ") || "none"}</p>
          </div>
          <button type="button" className="btn px-2.5! py-1! text-xs!" onClick={() => onLoad(p)}>Load into planner</button>
        </li>
      ))}
    </ol>
  );
}

/** Static heading, rendered into the exported HTML so it paints before the venture data loads. */
export function BudgetPlannerHeader() {
  return (
    <SectionHeader eyebrow="06 Validation & Forecasts" title="Where should the next research hours go?" actions={<Link href="/validation/" className="btn"><FlaskConical size={15} aria-hidden />Venture experiments</Link>}>
      Pick up to five ventures, price one test per key assumption, and set one budget. The planner checks every combination and recommends the tests that fit both the cost and the effort limit with the highest total score you assigned.
    </SectionHeader>
  );
}

export function BudgetPlannerWorkspace() {
  const list = useVentureList();
  const qc = useQueryClient();
  const ventureQs = useQueries({ queries: (list.data ?? []).map((v) => ({ queryKey: ["venture", v.id], queryFn: () => getGateway().getVenture(v.id) })) });
  const evalQs = useQueries({ queries: (list.data ?? []).map((v) => ({ queryKey: ["evaluation", v.id], queryFn: () => getGateway().evaluate(v.id) })) });
  const ventures = useMemo(() => Object.fromEntries(ventureQs.filter((q) => q.data).map((q) => [q.data!.id, q.data!])) as Record<string, Venture>, [ventureQs]);
  const expiredOf = useCallback((vid: string) => {
    const i = (list.data ?? []).findIndex((v) => v.id === vid);
    const rows = evalQs[i]?.data?.evidence_freshness?.rows ?? [];
    return new Set(rows.filter((r) => r.status === "EXPIRED").flatMap((r) => r.claim_ids));
  }, [list.data, evalQs]);
  const [scope, setScope] = useState<string[] | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [currency, setCurrency] = useState<"USD" | "BDT">("USD");
  const [costLimit, setCostLimit] = useState("");
  const [effortLimit, setEffortLimit] = useState("");
  const [label, setLabel] = useState("");
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [exampleUsed, setExampleUsed] = useState(false);

  // Start with up to five ventures and one suggested test per key assumption, once the records are loaded.
  const allLoaded = Boolean(list.data) && ventureQs.every((q) => q.data);
  if (allLoaded && scope === null) {
    const initial = (list.data ?? []).slice(0, MAX_VENTURES).map((v) => v.id);
    setScope(initial);
    setRows(initial.flatMap((id) => (ventures[id] ? suggestions(ventures[id], expiredOf(id)) : [])));
  }
  const toggle = (vid: string) => {
    if (!scope || !rows) return;
    if (scope.includes(vid)) { setScope(scope.filter((x) => x !== vid)); setRows(rows.filter((r) => r.venture_id !== vid)); }
    else if (scope.length < MAX_VENTURES && ventures[vid]) { setScope([...scope, vid]); setRows([...rows, ...suggestions(ventures[vid], expiredOf(vid)).filter((s) => !rows.some((r) => r.id === s.id))]); }
  };
  const update = (id: string, patch: Partial<Row>) => setRows((rs) => (rs ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const alternative = (r: Row) => setRows((rs) => {
    const list_ = rs ?? [];
    let n = 2;
    while (list_.some((x) => x.id === `${r.claim_id}-alt${n}`)) n++;
    const idx = list_.findIndex((x) => x.id === r.id);
    const copy: Row = { ...r, id: `${r.claim_id}-alt${n}`, title: `Alternative test ${n} for ${r.claim_id}`, experiment_id: null, cost: "", effort_hours: "", value_score: "" };
    return [...list_.slice(0, idx + 1), copy, ...list_.slice(idx + 1)];
  });
  const applyExample = () => {
    setCurrency(BUDGET_EXAMPLE.currency); setCostLimit(BUDGET_EXAMPLE.cost_limit); setEffortLimit(BUDGET_EXAMPLE.effort_hours_limit);
    setRows((rs) => (rs ?? []).map((r) => (BUDGET_EXAMPLE.tests[r.claim_id] && !complete(r) ? { ...r, ...BUDGET_EXAMPLE.tests[r.claim_id] } : r)));
    setExampleUsed(true);
  };
  const loadSaved = (p: SavedBudgetPlan) => {
    setScope(p.request.venture_ids.filter((id) => ventures[id]));
    setCurrency(p.request.budget.currency as "USD" | "BDT"); setCostLimit(p.request.budget.cost_limit); setEffortLimit(p.request.budget.effort_hours_limit);
    setRows(p.request.candidates.filter((c) => ventures[c.venture_id]).map((c) => ({ ...c, experiment_id: c.experiment_id ?? null })));
    setSaveMsg({ ok: true, text: `Loaded "${p.label}". Saving again creates a new plan; the saved one stays as it was.` });
  };

  const priced = (rows ?? []).filter(complete);
  const unpriced = (rows ?? []).filter((r) => !complete(r));
  const request: BudgetRequest | null = scope && scope.length && costLimit.trim() && effortLimit.trim()
    ? { budget: { currency, cost_limit: costLimit.trim(), effort_hours_limit: effortLimit.trim() }, venture_ids: scope, candidates: priced.map((r) => ({ ...r, cost: r.cost.trim(), effort_hours: r.effort_hours.trim(), value_score: r.value_score.trim() })) }
    : null;
  const preview = useQuery({ queryKey: ["budget-preview", request], queryFn: () => getGateway().planResearchBudget(request!), enabled: Boolean(request), placeholderData: keepPreviousData, retry: 0 });
  const save = async () => {
    if (!request) return;
    setSaveMsg(null);
    try {
      const p = await getGateway().saveResearchBudget({ ...request, label: label.trim() || undefined });
      await Promise.all([qc.invalidateQueries({ queryKey: ["budget-plans"] }), ...request.venture_ids.map((id) => qc.invalidateQueries({ queryKey: ["venture", id] }))]);
      setSaveMsg({ ok: true, text: `Saved "${p.label}" (${p.id}). Earlier plans are unchanged.` });
      setLabel("");
    } catch (e) { setSaveMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); }
  };

  if (list.isLoading || !allLoaded || scope === null || rows === null) return <Loading label="Loading ventures" />;
  return (
    <div className="space-y-6">
      <Notice tone="info" title="Scores are your judgment, not a forecast">Value scores (0 to 100) are relative priorities you enter. The plan is the best fit for those scores; it is not a calibrated return, a success probability or investment advice.</Notice>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card title="1. Ventures in this plan" eyebrow={`${scope.length} of max ${MAX_VENTURES}`}>
          <fieldset>
            <legend className="sr-only">Ventures in this plan</legend>
            <ul className="space-y-1.5">
              {(list.data ?? []).map((v) => {
                const on = scope.includes(v.id);
                return (
                  <li key={v.id}>
                    <label className={cx("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm", on ? "bg-surface-2" : "", !on && scope.length >= MAX_VENTURES ? "opacity-50" : "")}>
                      <input type="checkbox" checked={on} disabled={!on && scope.length >= MAX_VENTURES} onChange={() => toggle(v.id)} className="h-4 w-4 accent-[var(--amber)]" />
                      <span className="flex-1">{v.name}</span>
                      <span className="text-xs text-muted">{(() => { const n = (rows ?? []).filter((r) => r.venture_id === v.id).length; return `${n} ${n === 1 ? "test" : "tests"}`; })()}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        </Card>
        <Card title="2. Budget" eyebrow="One currency, no conversion">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Currency" htmlFor="bp-cur"><select id="bp-cur" className="field" value={currency} onChange={(e) => setCurrency(e.target.value as "USD" | "BDT")}><option>USD</option><option>BDT</option></select></Field>
            <Field label="Cost limit" htmlFor="bp-cost" hint={`Total ${currency}, up to 2 decimals`}><input id="bp-cost" className="field font-mono" inputMode="decimal" value={costLimit} onChange={(e) => setCostLimit(e.target.value)} placeholder="1500" /></Field>
            <Field label="Effort limit (hours)" htmlFor="bp-hours" hint="Total researcher hours"><input id="bp-hours" className="field font-mono" inputMode="decimal" value={effortLimit} onChange={(e) => setEffortLimit(e.target.value)} placeholder="50" /></Field>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" className="btn" onClick={applyExample}><Wand2 size={15} aria-hidden />Fill illustrative numbers</button>
            <p className="text-xs text-muted">Fills empty rows for the fictional seed ventures with made-up numbers labeled SIMULATED.</p>
          </div>
          {exampleUsed ? <p className="mt-2 flex items-center gap-2 text-xs text-ink-2"><LabelTag label="SIMULATED" />Illustrative costs, hours and scores: not estimates of real research costs.</p> : null}
        </Card>
      </div>

      <Card title="3. Candidate tests" eyebrow={`${priced.length} priced, ${unpriced.length} not priced yet`}>
        {rows.length ? (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
            <table className="data-table">
              <caption>One suggested test per uncertain key assumption. Add an alternative to compare two ways of testing the same assumption; only one can be selected. Rows without cost, hours and score are left out of the plan.</caption>
              <thead><tr><th scope="col">Test</th><th scope="col">Assumption</th><th scope="col" className="num">Cost ({currency})</th><th scope="col" className="num">Hours</th><th scope="col" className="num">Score 0 to 100</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const v = ventures[r.venture_id];
                  const claim = v?.claims.find((c) => c.id === r.claim_id);
                  return (
                    <tr key={r.id}>
                      <td className="min-w-[14rem]">
                        <label className="sr-only" htmlFor={`bt-${r.id}`}>Title for test {r.id}</label>
                        <input id={`bt-${r.id}`} className="field py-1! text-sm!" value={r.title} onChange={(e) => update(r.id, { title: e.target.value })} />
                        <p className="mt-1 font-mono text-[0.68rem] text-muted">{r.id}{r.experiment_id ? ` / experiment ${r.experiment_id}` : ""}</p>
                      </td>
                      <td className="min-w-[14rem] text-sm"><p className="font-semibold text-ink">{v?.name}</p><div className="flex items-start gap-1.5">{claim ? <ClaimStatus state={claim.state} compact /> : null}<span className="text-ink-2">{claim?.text}</span></div></td>
                      {(["cost", "effort_hours", "value_score"] as const).map((k) => (
                        <td key={k} className="text-right">
                          <label className="sr-only" htmlFor={`b${k}-${r.id}`}>{k === "cost" ? "Cost" : k === "effort_hours" ? "Hours" : "Score"} for {r.id}</label>
                          <input id={`b${k}-${r.id}`} className="field w-24 py-1! text-right font-mono text-xs!" inputMode="decimal" value={r[k]} onChange={(e) => update(r.id, { [k]: e.target.value })} />
                        </td>
                      ))}
                      <td className="whitespace-nowrap">
                        <button type="button" className="rounded p-1.5 text-muted hover:bg-surface-3 hover:text-ink" aria-label={`Add alternative test for ${r.claim_id}`} onClick={() => alternative(r)}><CopyPlus size={15} /></button>
                        <button type="button" className="rounded p-1.5 text-muted hover:bg-surface-3 hover:text-contradicted" aria-label={`Remove test ${r.id}`} onClick={() => setRows(rows.filter((x) => x.id !== r.id))}><Trash2 size={15} /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="No candidate tests">The selected ventures have no uncertain key assumptions, or all rows were removed.</EmptyState>}
      </Card>

      {!request ? <Notice tone="info" title="Set a cost and an effort limit to see the plan" /> : preview.isError ? <Notice tone="bad" title="The plan cannot be computed">{preview.error instanceof Error ? preview.error.message : String(preview.error)}. Nothing was guessed.</Notice> : preview.data ? <PlanResult plan={preview.data} ventures={ventures} /> : <Loading label="Planning" />}

      <Card title="Save and compare plans" eyebrow="Append-only history" actions={<History size={16} aria-hidden className="text-muted" />}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Plan name (optional)" htmlFor="bp-label"><input id="bp-label" className="field" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Q1 discovery" /></Field>
          <button type="button" className="btn btn-primary" onClick={save} disabled={!request || !preview.data || preview.isError}><Save size={15} aria-hidden />Save plan</button>
          <p className="text-xs text-muted">{APP_MODE === "demo" ? "Stored in this browser." : "Stored in PostgreSQL; the table rejects edits and deletes."}</p>
        </div>
        {saveMsg ? <div className="mt-3"><Notice tone={saveMsg.ok ? "info" : "bad"} title={saveMsg.ok ? "Done" : "Not saved"}>{saveMsg.text}</Notice></div> : null}
        <div className="mt-5"><SavedPlans onLoad={loadSaved} /></div>
      </Card>
    </div>
  );
}
