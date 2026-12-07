"use client";
import { GitBranch, RotateCcw, Save } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { runScenario, ScenarioError, SENSITIVITY_DRIVERS, sensitivityFor, sortSensitivity, type AssumptionDriver, type ScenarioInputs, type ScenarioResult, type SensitivityEntry, type Venture } from "@vdos/domain";
import { useVentureMutation } from "@/hooks/data";
import { getGateway } from "@/lib/gateway-factory";
import { fmtMoney, fmtNum, fmtPct, human } from "@/lib/format";
import { Chart } from "../chart";
import { WithVenture } from "../page";
import { CashChart, CustomersChart, FlowsChart } from "../viz";
import { Card, Field, LabelTag, Notice, SectionHeader, Stat } from "../ui";
import { AssumptionBreakpoints } from "./assumption-breakpoints";

type NumKey = "price_per_customer_monthly" | "variable_cost_per_customer_monthly" | "fixed_costs_monthly" | "cac_per_new_customer" | "new_customers_per_month" | "new_customer_growth_rate_monthly" | "monthly_churn_rate" | "starting_cash" | "starting_customers";
const SLIDERS: { key: NumKey; label: string; max: (i: ScenarioInputs) => number; step: number; pct?: boolean; money?: boolean }[] = [
  { key: "price_per_customer_monthly", label: "Price per customer / month", max: (i) => Math.max(10, Number(i.price_per_customer_monthly) * 3), step: 1, money: true },
  { key: "variable_cost_per_customer_monthly", label: "Variable cost per customer / month", max: (i) => Math.max(10, Number(i.price_per_customer_monthly) * 2), step: 1, money: true },
  { key: "fixed_costs_monthly", label: "Fixed operating costs / month", max: (i) => Math.max(1000, Number(i.fixed_costs_monthly) * 3), step: 100, money: true },
  { key: "cac_per_new_customer", label: "CAC per new customer", max: (i) => Math.max(100, Number(i.cac_per_new_customer) * 3), step: 10, money: true },
  { key: "new_customers_per_month", label: "New customers / month", max: (i) => Math.max(20, Number(i.new_customers_per_month) * 4), step: 1 },
  { key: "new_customer_growth_rate_monthly", label: "Growth of new customers / month", max: () => 0.2, step: 0.005, pct: true },
  { key: "monthly_churn_rate", label: "Monthly churn", max: () => 0.3, step: 0.005, pct: true },
  { key: "starting_cash", label: "Starting cash", max: (i) => Math.max(10000, Number(i.starting_cash) * 3), step: 1000, money: true },
];

function ScenarioSlider({ k, inputs, onChange }: { k: (typeof SLIDERS)[number]; inputs: ScenarioInputs; onChange: (key: NumKey, v: string) => void }) {
  const value = inputs[k.key] ?? "0";
  const id = `sl-${k.key}`;
  const max = k.max(inputs);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-ink-2">{k.label}</label>
        <input aria-label={`${k.label} exact value`} className="field w-28 py-1! text-right font-mono text-xs!" inputMode="decimal" value={value} onChange={(e) => onChange(k.key, e.target.value)} />
      </div>
      <input id={id} type="range" min={0} max={max} step={k.step} value={Math.min(Number(value) || 0, max)} onChange={(e) => onChange(k.key, e.target.value)} className="w-full accent-[var(--amber)]" aria-valuetext={k.pct ? fmtPct(value) : k.money ? fmtMoney(value, inputs.currency) : value} />
      <p className="text-right font-mono text-[0.68rem] text-muted">{k.pct ? fmtPct(value) : k.money ? fmtMoney(value, inputs.currency, 2) : fmtNum(value, 2)}</p>
    </div>
  );
}

/** Sensitivity runs 12 extra scenarios; schedule them one per task so typing and sliding stay responsive. */
function useSensitivity(inputs: ScenarioInputs, baseEndingCash: string): SensitivityEntry[] | null {
  const [state, setState] = useState<{ key: string; rows: SensitivityEntry[] | null }>({ key: "", rows: null });
  const key = JSON.stringify(inputs);
  useEffect(() => {
    let cancelled = false;
    const acc: SensitivityEntry[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    SENSITIVITY_DRIVERS.forEach((d, i) => {
      timers.push(setTimeout(() => {
        if (cancelled) return;
        acc.push(sensitivityFor(inputs, d, baseEndingCash));
        if (acc.length === SENSITIVITY_DRIVERS.length) setState({ key, rows: sortSensitivity(acc) });
      }, 120 + i * 16));
    });
    return () => { cancelled = true; timers.forEach(clearTimeout); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state.rows : null;
}

function Results({ r, currency, inputs }: { r: ScenarioResult; currency: string; inputs: ScenarioInputs }) {
  const s = r.summary;
  const computedSens = useSensitivity(inputs, r.summary.ending_cash);
  const sens = useMemo(() => computedSens ?? [], [computedSens]);
  const sensSeries = useMemo(() => [{ name: "Ending-cash swing for +/-20%", kind: "bar" as const, data: sens.map((x) => Number(x.ending_cash_swing)), color: "var(--series-1)" }], [sens]);
  const sensCats = useMemo(() => sens.map((x) => human(x.driver).replace(" monthly", "")), [sens]);
  const fmt = useCallback((v: number) => fmtNum(String(Math.round(v)), 0), []);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Ending cash" value={fmtMoney(s.ending_cash, currency)} tone={s.ending_cash.startsWith("-") ? "bad" : "amber"} sub={s.usd && currency !== "USD" ? `${fmtMoney(s.usd.ending_cash_usd, "USD")} at ${fmtNum(s.usd.rate_usd_to_local, 2)} ${currency}/USD` : undefined} />
        <Stat label="Break-even customers" value={s.break_even_customers ?? "undefined"} sub={s.break_even_note} />
        <Stat label="Operating break-even month" value={s.break_even_month ? `M${s.break_even_month}` : "not reached"} />
        <Stat label="Runway" value={s.runway_months ? `${s.runway_months} mo` : human(s.runway_state)} sub="starting cash / month-1 net burn" />
        <Stat label="LTV / CAC" value={s.ltv_to_cac ? `${fmtNum(s.ltv_to_cac, 2)}x` : "undefined"} sub={s.ltv ? "rough heuristic, not financial advice" : s.ltv_note} />
      </div>
      {s.cash_out_month ? <Notice tone="bad" title={`Cash runs out in month ${s.cash_out_month}`}>Under these simulated assumptions the balance goes negative. Raise cash, cut burn or change the plan.</Notice> : null}
      {s.scaling_breakpoints.length ? <Notice tone="warn" title="Capacity breakpoints">{s.scaling_breakpoints.map((b) => <p key={b.month}>Month {b.month}: at {fmtNum(b.customers, 1)} customers the step cost rises to {fmtMoney(b.step_costs, currency)} / month ({b.step_units} step{b.step_units > 1 ? "s" : ""}).</p>)}<p className="mt-1 text-xs">Breakpoints come from the stated capacity rule, not from observed data.</p></Notice> : null}
      <Card title={`${r.months}-month projection`} eyebrow={`${currency}, nominal`}>
        <div className="grid gap-6 lg:grid-cols-2">
          <div><p className="eyebrow mb-2">Cash balance</p><CashChart rows={r.rows} currency={currency} /></div>
          <div><p className="eyebrow mb-2">Customers: base, new and churned</p><CustomersChart rows={r.rows} /></div>
        </div>
        <p className="eyebrow mt-6 mb-2">Revenue against stacked costs</p>
        <FlowsChart rows={r.rows} currency={currency} />
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-amber">Monthly table</summary>
          <div className="mt-3 max-h-[28rem] overflow-auto" tabIndex={0} role="region" aria-label="Monthly table, scrollable">
            <table className="data-table">
              <caption>Deterministic monthly model, engine {r.engine_version}. Customers are expected counts (4 dp); money is rounded half-even to cents each month.</caption>
              <thead><tr>{["Month", "Customers", "New", "Churned", "Revenue", "Variable", "Fixed + steps", "Acquisition", "Operating", "Net cash", "Cash end"].map((h) => <th key={h} scope="col" className="num">{h}</th>)}</tr></thead>
              <tbody>{r.rows.map((x) => <tr key={x.month}><td className="num">{x.month}</td><td className="num">{fmtNum(x.customers_end, 1)}</td><td className="num">{fmtNum(x.new_customers, 1)}</td><td className="num">{fmtNum(x.churned_customers, 1)}</td><td className="num">{fmtNum(x.revenue, 0)}</td><td className="num">{fmtNum(x.variable_costs, 0)}</td><td className="num">{fmtNum(x.fixed_costs, 0)}</td><td className="num">{fmtNum(x.acquisition_spend, 0)}</td><td className="num">{fmtNum(x.operating_result, 0)}</td><td className="num">{fmtNum(x.net_cash_flow, 0)}</td><td className="num">{fmtNum(x.cash_end, 0)}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      </Card>
      <Card title="Sensitivity" eyebrow="Each driver at 80% and 120%">
        {!computedSens ? <p role="status" className="mb-3 text-xs text-muted">Computing sensitivity…</p> : null}
        <div className="grid gap-6 lg:grid-cols-2">
          <Chart horizontal height={260} label="Ending-cash swing by driver; detail in the adjacent table" categories={sensCats} series={sensSeries} yFormatter={fmt} />
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table"><table className="data-table">
            <caption>Ending cash when one driver moves 20% down or up, others fixed.</caption>
            <thead><tr><th scope="col">Driver</th><th scope="col" className="num">at 80%</th><th scope="col" className="num">at 120%</th><th scope="col" className="num">Swing</th></tr></thead>
            <tbody>{sens.map((x) => <tr key={x.driver}><td>{human(x.driver)}</td><td className="num">{fmtNum(x.low.ending_cash, 0)}</td><td className="num">{fmtNum(x.high.ending_cash, 0)}</td><td className="num">{fmtNum(x.ending_cash_swing, 0)}</td></tr>)}</tbody>
          </table></div>
        </div>
      </Card>
    </div>
  );
}

function Compare({ v }: { v: Venture }) {
  const [a, setA] = useState(v.scenarios[0]?.id ?? "");
  const [b, setB] = useState(v.scenarios[v.scenarios.length - 1]?.id ?? "");
  const run = (id: string) => { const s = v.scenarios.find((x) => x.id === id); if (!s) return null; try { return { s, r: runScenario(s.inputs, { sensitivity: false }) }; } catch { return null; } };
  const ra = run(a), rb = run(b);
  const rows: [string, (x: NonNullable<typeof ra>) => string][] = [
    ["Currency", (x) => x.s.inputs.currency], ["Months", (x) => String(x.r.months)], ["Price / mo", (x) => fmtMoney(x.s.inputs.price_per_customer_monthly, x.s.inputs.currency, 2)], ["Fixed / mo", (x) => fmtMoney(x.s.inputs.fixed_costs_monthly, x.s.inputs.currency)], ["Churn", (x) => fmtPct(x.s.inputs.monthly_churn_rate)],
    ["Break-even customers", (x) => String(x.r.summary.break_even_customers ?? "undefined")], ["Break-even month", (x) => (x.r.summary.break_even_month ? `M${x.r.summary.break_even_month}` : "not reached")], ["Ending customers", (x) => fmtNum(x.r.summary.ending_customers, 1)], ["Ending cash", (x) => fmtMoney(x.r.summary.ending_cash, x.s.inputs.currency)], ["Ending cash (USD)", (x) => (x.r.summary.usd ? fmtMoney(x.r.summary.usd.ending_cash_usd, "USD") : "no FX")],
  ];
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Version A" htmlFor="cmp-a"><select id="cmp-a" className="field" value={a} onChange={(e) => setA(e.target.value)}>{v.scenarios.map((s) => <option key={s.id} value={s.id}>{s.name} v{s.version}</option>)}</select></Field>
        <Field label="Version B" htmlFor="cmp-b"><select id="cmp-b" className="field" value={b} onChange={(e) => setB(e.target.value)}>{v.scenarios.map((s) => <option key={s.id} value={s.id}>{s.name} v{s.version}</option>)}</select></Field>
      </div>
      {ra && rb ? (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table"><table className="data-table">
          <caption>Side-by-side comparison of two saved scenario versions. Different currencies are compared only through the USD row, which uses each version&apos;s own dated FX input.</caption>
          <thead><tr><th scope="col">Metric</th><th scope="col" className="num">A: {ra.s.name} v{ra.s.version}</th><th scope="col" className="num">B: {rb.s.name} v{rb.s.version}</th></tr></thead>
          <tbody>{rows.map(([l, f]) => <tr key={l}><td>{l}</td><td className="num">{f(ra)}</td><td className="num">{f(rb)}</td></tr>)}</tbody>
        </table></div>
      ) : <p className="text-sm text-muted">Select two valid versions.</p>}
    </div>
  );
}

function Inner({ v }: { v: Venture }) {
  const [selId, setSelId] = useState(() => (v.scenarios.find((s) => s.name === "Base") ?? v.scenarios[0])?.id ?? "");
  const selected = v.scenarios.find((s) => s.id === selId);
  const [draft, setDraft] = useState<ScenarioInputs | null>(selected?.inputs ?? null);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const selectedKey = selected?.id ?? null;
  const [draftFor, setDraftFor] = useState(selectedKey);
  if (selected && selectedKey !== draftFor) {
    setDraftFor(selectedKey);
    setDraft(selected.inputs);
  }
  const save = useVentureMutation(v.id, (args: { name: string; inputs: ScenarioInputs; parent: string | null }) => getGateway().saveScenario(v.id, args.name, args.inputs, args.parent));
  const computed = useMemo(() => {
    if (!draft) return null;
    try { return { r: runScenario(draft, { sensitivity: false }) }; } catch (e) { return { error: e instanceof ScenarioError ? e.message : String(e) }; }
  }, [draft]);
  if (!v.scenarios.length) return <Notice tone="info" title="No scenarios yet">Save a scenario through the API or Economics Lab to start simulating this venture.</Notice>;
  if (!selected || !draft) return <p role="status" className="p-6 text-sm text-muted">Loading scenario version…</p>;
  const set = (key: NumKey, value: string) => setDraft((d) => {
    if (!d || d[key] === value.trim()) return d;
    const refs = { ...d.assumption_claim_ids };
    delete refs[key as AssumptionDriver];
    return { ...d, [key]: value.trim(), assumption_claim_ids: Object.keys(refs).length ? refs : undefined };
  });
  const link = (driver: AssumptionDriver, claimId: string) => setDraft((d) => {
    if (!d) return d;
    const refs = { ...d.assumption_claim_ids };
    if (claimId) refs[driver] = claimId;
    else delete refs[driver];
    return { ...d, assumption_claim_ids: Object.keys(refs).length ? refs : undefined };
  });
  const dirty = JSON.stringify(draft) !== JSON.stringify(selected.inputs);
  const onSave = async () => {
    setSaveMsg(null);
    try {
      const s = await save.mutateAsync({ name: selected.name, inputs: draft, parent: selected.id });
      setSaveMsg({ ok: true, text: `Saved ${s.name} v${s.version}. The previous version is unchanged.` });
      setSelId(s.id);
    } catch (e) { setSaveMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); }
  };
  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[22rem_1fr]">
        <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <Card>
            <div className="space-y-4">
              <Field label="Scenario version" htmlFor="sim-sel"><select id="sim-sel" className="field" value={selId} onChange={(e) => { setSelId(e.target.value); setSaveMsg(null); }}>{v.scenarios.map((s) => <option key={s.id} value={s.id}>{s.name} v{s.version} ({s.inputs.currency})</option>)}</select></Field>
              <div className="flex flex-wrap items-center gap-2"><LabelTag label={selected.label} />{selected.note ? <span className="text-xs text-muted">{selected.note}</span> : null}</div>
              <Field label="Months" htmlFor="sim-months"><select id="sim-months" className="field" value={draft.months} onChange={(e) => setDraft({ ...draft, months: Number(e.target.value) })}>{[6, 12, 18, 24].map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
              {SLIDERS.map((k) => <ScenarioSlider key={k.key} k={k} inputs={draft} onChange={set} />)}
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" className="btn btn-primary" onClick={onSave} disabled={!dirty || save.isPending || Boolean(computed && "error" in computed)}><Save size={15} aria-hidden />Save as v{Math.max(...v.scenarios.filter((s) => s.name === selected.name).map((s) => s.version)) + 1}</button>
                <button type="button" className="btn" onClick={() => setDraft(selected.inputs)} disabled={!dirty}><RotateCcw size={15} aria-hidden />Revert</button>
              </div>
              {saveMsg ? <Notice tone={saveMsg.ok ? "info" : "bad"} title={saveMsg.ok ? "Version saved" : "Not saved"}>{saveMsg.text}</Notice> : null}
            </div>
          </Card>
        </aside>
        <div aria-live="polite">
          {computed && "error" in computed ? <Notice tone="bad" title="Invalid inputs">{computed.error}. Nothing is computed until the inputs are valid.</Notice> : computed?.r ? (
            <div className="space-y-6">
              <AssumptionBreakpoints inputs={draft} venture={v} onLink={link} />
              <Results r={computed.r} currency={draft.currency} inputs={draft} />
            </div>
          ) : null}
        </div>
      </div>
      <Card title="Compare versions" eyebrow={<span className="inline-flex items-center gap-1"><GitBranch size={12} aria-hidden />Immutable history</span>}>
        <Compare v={v} />
      </Card>
    </div>
  );
}

/** Static heading, rendered into the exported HTML so it paints before the venture data loads. */
export function SimulatorHeader() {
  return (
    <SectionHeader eyebrow="05 Venture Simulator" title="Change an assumption, watch the plan move">
        A deterministic monthly model with break-even, runway, capacity breakpoints and sensitivity. The live preview runs the parity-tested engine in your browser; saving creates an immutable new version.
    </SectionHeader>
  );
}

export function SimulatorWorkspace() {
  return <WithVenture>{(v) => <Inner key={v.id} v={v} />}</WithVenture>;
}
