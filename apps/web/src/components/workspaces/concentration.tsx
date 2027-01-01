"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChartLine, History, Plus, Save, Trash2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { analyzeConcentration, ConcentrationError, MAX_ACCOUNTS, runScenario, type AccountKind, type ConcentrationResult, type RevenueAccount, type Scenario, type Venture } from "@vdos/domain";
import { fmtDate, fmtMoney, fmtNum, fmtPct, human } from "@/lib/format";
import { getGateway } from "@/lib/gateway-factory";
import type { SavedConcentration } from "@/lib/gateway";
import { Chart } from "../chart";
import { Card, EmptyState, Field, LabelTag, Loading, Notice, Pill, SectionHeader, Stat, cx } from "../ui";
import { WithVenture } from "../page";

const LEVEL_TONE = { LOW: "good", MODERATE: "warn", HIGH: "bad" } as const;
const AMOUNT = /^\d+(\.\d{1,2})?$/;
/** True when cash runs out, and sooner than in the base scenario. */
const sooner = (after: number | null, base: number | null) => after !== null && (base === null || after < base);

type Row = RevenueAccount & { kind: AccountKind };

let seq = 0;
const newRow = (kind: AccountKind, name = "", monthly_revenue = ""): Row => ({ id: `acct-${Date.now().toString(36)}-${(seq++).toString(36)}`, name, kind, monthly_revenue });

/** An example mix sized to the scenario's month-12 modeled revenue (or its last month), labeled as simulated. */
function exampleMix(s: Scenario): Row[] {
  const rows = runScenario(s.inputs, { sensitivity: false }).rows;
  const ref = Number(rows[Math.min(11, rows.length - 1)].revenue) || 10000;
  const part = (x: number) => (Math.round(ref * x * 100) / 100).toFixed(2);
  return [
    newRow("CUSTOMER", "Largest account (example)", part(0.38)),
    newRow("CUSTOMER", "Second account (example)", part(0.17)),
    newRow("CUSTOMER", "Third account (example)", part(0.09)),
    newRow("SEGMENT", "All other customers (example)", part(0.36)),
  ];
}

function compute(s: Scenario | undefined, rows: Row[], lost: string[], month: number): { r?: ConcentrationResult; error?: string } {
  if (!s) return {};
  const filled = rows.filter((r) => r.name.trim() || r.monthly_revenue.trim());
  if (!filled.length) return {};
  const bad = filled.find((r) => !AMOUNT.test(r.monthly_revenue.trim()));
  if (bad) return { error: `${bad.name || "A row"}: enter monthly revenue as a number with up to 2 decimals.` };
  try {
    return { r: analyzeConcentration({ scenario: s.inputs, accounts: filled.map((r) => ({ ...r, monthly_revenue: r.monthly_revenue.trim() })), loss: { account_ids: lost.filter((id) => filled.some((r) => r.id === id)), month } }) };
  } catch (e) {
    return { error: e instanceof ConcentrationError ? e.message : String(e) };
  }
}

function MixTable({ rows, setRows, lost, setLost, currency }: { rows: Row[]; setRows: (r: Row[]) => void; lost: string[]; setLost: (l: string[]) => void; currency: string }) {
  const update = (id: string, patch: Partial<Row>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  return (
    <>
    <p className="text-sm text-ink-2">Current monthly revenue by customer or segment, in {currency}. Tick the ones to lose in the loss test.</p>
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Revenue mix">
      <table className="data-table">
        <caption className="sr-only">Current monthly revenue by customer or segment, in {currency}.</caption>
        <thead><tr><th scope="col">Lose</th><th scope="col">Customer or segment</th><th scope="col">Type</th><th scope="col" className="num">Monthly revenue</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id}>
              <td><input type="checkbox" className="h-4 w-4 accent-[var(--amber)]" aria-label={`Lose ${r.name || `row ${i + 1}`}`} checked={lost.includes(r.id)} onChange={(e) => setLost(e.target.checked ? [...lost, r.id] : lost.filter((x) => x !== r.id))} /></td>
              <td className="min-w-[13rem]"><input className="field py-1.5!" aria-label={`Name, row ${i + 1}`} value={r.name} maxLength={120} onChange={(e) => update(r.id, { name: e.target.value })} /></td>
              <td><select className="field py-1.5!" aria-label={`Type, row ${i + 1}`} value={r.kind} onChange={(e) => update(r.id, { kind: e.target.value as AccountKind })}><option value="CUSTOMER">Customer</option><option value="SEGMENT">Segment</option></select></td>
              <td className="num"><input className="field w-32 py-1.5! text-right font-mono" inputMode="decimal" aria-label={`Monthly revenue, row ${i + 1}`} value={r.monthly_revenue} onChange={(e) => update(r.id, { monthly_revenue: e.target.value })} /></td>
              <td><button type="button" className="rounded p-1.5 text-muted hover:bg-surface-3 hover:text-contradicted" aria-label={`Remove ${r.name || `row ${i + 1}`}`} onClick={() => { setRows(rows.filter((x) => x.id !== r.id)); setLost(lost.filter((x) => x !== r.id)); }}><Trash2 size={14} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

function ShareBars({ r }: { r: ConcentrationResult }) {
  return (
    <ul className="space-y-2" aria-label="Share of revenue by customer or segment">
      {r.accounts.map((a) => (
        <li key={a.id} className="grid grid-cols-[minmax(0,11rem)_1fr_3.5rem] items-center gap-3 text-sm">
          <span className="truncate" title={a.name}>{a.name}{a.kind === "SEGMENT" ? <span className="ml-1 text-xs text-muted">segment</span> : null}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-surface-3" aria-hidden><span className={cx("block h-full rounded-full", a.rank === 1 ? "bg-amber" : "bg-mineral/70")} style={{ width: `${Number(a.share) * 100}%` }} /></span>
          <span className="text-right font-mono text-xs">{fmtPct(a.share)}</span>
        </li>
      ))}
    </ul>
  );
}

function LossOutcome({ r }: { r: ConcentrationResult }) {
  const l = r.loss!;
  const c = r.currency;
  const names = l.account_ids.map((id) => r.accounts.find((a) => a.id === id)?.name ?? id).join(", ");
  const series = useMemo(() => [
    { name: "Base scenario", data: l.rows.map((x) => Number(x.cash_end_base)), color: "var(--mineral)" },
    { name: `After losing ${fmtPct(l.lost_share)} of revenue`, data: l.rows.map((x) => Number(x.cash_end_after)), color: "var(--contradicted)", dashed: true },
  ], [l]);
  const categories = useMemo(() => l.rows.map((x) => `M${x.month}`), [l]);
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">Losing <b className="text-ink">{names}</b> from month {l.month}.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Revenue lost" value={fmtMoney(l.lost_revenue, c)} sub={`months ${l.month} to ${r.months}`} tone="bad" />
        <Stat label="Ending cash" value={fmtMoney(l.after.ending_cash, c)} sub={`base ${fmtMoney(r.base.ending_cash, c)}`} />
        <Stat label="Change in ending cash" value={fmtMoney(l.ending_cash_change, c)} tone={Number(l.ending_cash_change) < 0 ? "warn" : undefined} />
        <Stat label="Cash runs out" value={l.after.cash_out_month ? `Month ${l.after.cash_out_month}` : "No"} sub={r.base.cash_out_month ? `base: month ${r.base.cash_out_month}` : "base: no"} tone={sooner(l.after.cash_out_month, r.base.cash_out_month) ? "bad" : undefined} />
      </div>
      <Chart categories={categories} series={series} label={`Month-end cash in ${c} for the base scenario and after the loss, months 1 to ${r.months}. The sensitivity table lists ending values.`} height={240} yFormatter={(v) => fmtNum(String(Math.round(v)), 0)} />
    </div>
  );
}

function SingleLossTable({ r }: { r: ConcentrationResult }) {
  const c = r.currency;
  return (
    <div className="space-y-3">
    <p className="text-sm text-ink-2">Effect of losing each entry on its own from month {r.loss_month}, largest effect first. {r.base.cash_out_month ? `In the base scenario cash runs out in month ${r.base.cash_out_month}; earlier months are highlighted.` : "The base scenario does not run out of cash."}</p>
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
      <table className="data-table">
        <caption className="sr-only">Effect of losing each entry on its own from month {r.loss_month}, largest effect first.</caption>
        <thead><tr><th scope="col">Customer or segment</th><th scope="col" className="num">Share</th><th scope="col" className="num">Revenue lost</th><th scope="col" className="num">Ending cash</th><th scope="col" className="num">Change</th><th scope="col">Cash runs out</th></tr></thead>
        <tbody>
          {r.single_loss.map((x) => (
            <tr key={x.id}>
              <td>{x.name}</td>
              <td className="num">{fmtPct(x.share)}</td>
              <td className="num">{fmtMoney(x.lost_revenue, c)}</td>
              <td className="num">{fmtMoney(x.ending_cash_after, c)}</td>
              <td className="num">{fmtMoney(x.ending_cash_change, c)}</td>
              <td>{x.cash_out_month ? (sooner(x.cash_out_month, r.base.cash_out_month) ? <Pill tone="bad">Month {x.cash_out_month}</Pill> : <span>Month {x.cash_out_month}</span>) : <span className="text-muted">No</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
  );
}

function SavedList({ v, onLoad }: { v: Venture; onLoad: (s: SavedConcentration) => void }) {
  const list = useQuery({ queryKey: ["concentration", v.id], queryFn: () => getGateway().listConcentration(v.id) });
  if (list.isLoading) return <Loading />;
  if (!list.data?.length) return <p className="text-sm text-muted">No saved analyses yet. Saved analyses cannot be edited; save again to keep a new one.</p>;
  return (
    <ul className="divide-y divide-line">
      {list.data.map((s) => {
        const r = s.result;
        return (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
            <div className="min-w-0">
              <p className="font-semibold text-ink">{s.label}</p>
              <p className="text-xs text-muted">{fmtDate(s.created_at)}, {r.scenario.name} v{r.scenario.version}, largest share {fmtPct(r.concentration.largest.share)}{r.loss ? `, loss changes ending cash by ${fmtMoney(r.loss.ending_cash_change, r.currency)}` : ""}</p>
            </div>
            <div className="flex items-center gap-2"><Pill tone={LEVEL_TONE[r.concentration.level]}>{human(r.concentration.level)}</Pill><button type="button" className="btn py-1!" onClick={() => onLoad(s)}>Load</button></div>
          </li>
        );
      })}
    </ul>
  );
}

function Inner({ v }: { v: Venture }) {
  const qc = useQueryClient();
  const [sid, setSid] = useState(() => (v.scenarios.find((s) => s.name === "Base") ?? v.scenarios[0])?.id ?? "");
  const scenario = v.scenarios.find((s) => s.id === sid);
  const [rows, setRows] = useState<Row[]>([]);
  const [lost, setLost] = useState<string[]>([]);
  const [month, setMonth] = useState(1);
  const [label, setLabel] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const months = scenario?.inputs.months ?? 24;
  const m = Math.min(month, months);
  const { r, error } = compute(scenario, rows, lost, m);

  if (!v.scenarios.length) return <Notice tone="info" title="No scenarios yet">Save a scenario in the Venture Simulator first.</Notice>;
  const currency = scenario?.inputs.currency ?? "USD";
  const seeded = v.label === "SEEDED_FICTIONAL";

  const save = async () => {
    if (!r || !scenario) return;
    setBusy(true); setMsg(null);
    try {
      const filled = rows.filter((x) => x.name.trim() || x.monthly_revenue.trim());
      const s = await getGateway().saveConcentration(v.id, { scenario_id: scenario.id, accounts: filled.map((x) => ({ ...x, monthly_revenue: x.monthly_revenue.trim() })), loss: { account_ids: lost.filter((id) => filled.some((x) => x.id === id)), month: m }, label });
      setMsg({ ok: true, text: `Saved "${s.label}". The scenario is unchanged.` });
      setLabel("");
      await qc.invalidateQueries({ queryKey: ["concentration", v.id] });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); }
    finally { setBusy(false); }
  };
  const load = (s: SavedConcentration) => {
    setSid(s.request.scenario_id);
    setRows(s.request.accounts.map((a) => ({ ...a, kind: a.kind ?? "CUSTOMER" })));
    setLost(s.request.loss.account_ids);
    setMonth(s.request.loss.month);
    setMsg(null);
  };

  return (
    <div className="space-y-6">
      <Card title="Revenue mix" actions={seeded ? <LabelTag label="SIMULATED" /> : null}>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <Field label="Scenario version" htmlFor="cc-scenario" hint="The scenario is read, never changed.">
              <select id="cc-scenario" className="field" value={sid} onChange={(e) => setSid(e.target.value)}>{v.scenarios.map((s) => <option key={s.id} value={s.id}>{s.name} v{s.version} ({s.inputs.currency})</option>)}</select>
            </Field>
            <Field label="Loss starts in month" htmlFor="cc-month">
              <select id="cc-month" className="field" value={m} onChange={(e) => setMonth(Number(e.target.value))}>{Array.from({ length: months }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}</select>
            </Field>
          </div>
          {rows.length ? <MixTable rows={rows} setRows={setRows} lost={lost} setLost={setLost} currency={currency} /> : <EmptyState title="No revenue mix yet">Add your largest customers or segments with their current monthly revenue, or fill an example.</EmptyState>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" disabled={rows.length >= MAX_ACCOUNTS} onClick={() => setRows([...rows, newRow("CUSTOMER")])}><Plus size={15} aria-hidden />Add customer</button>
            <button type="button" className="btn" disabled={rows.length >= MAX_ACCOUNTS} onClick={() => setRows([...rows, newRow("SEGMENT")])}><Plus size={15} aria-hidden />Add segment</button>
            {scenario ? <button type="button" className="btn" onClick={() => { const ex = exampleMix(scenario); setRows(ex); setLost([ex[0].id]); setMonth(Math.min(7, months)); setMsg(null); }}><Wand2 size={15} aria-hidden />Fill example mix</button> : null}
          </div>
          <p className="text-xs text-muted">The amounts set each entry&apos;s share. Those shares are applied to the scenario&apos;s modeled revenue every month; losing an entry removes its share of revenue and variable cost from the chosen month. Fixed, step and acquisition costs stay as they are. Example rows are made up.</p>
          {error ? <Notice tone="bad" title="Cannot calculate">{error}</Notice> : null}
        </div>
      </Card>

      {r ? (
        <>
          <Card title="Concentration">
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Largest share" value={fmtPct(r.concentration.largest.share)} sub={r.concentration.largest.name} tone="amber" />
                <Stat label="Top three" value={fmtPct(r.concentration.top3_share)} sub={`${r.concentration.accounts_for_half} of ${r.accounts.length} ${r.accounts.length === 1 ? "entry makes" : "entries make"} up half`} />
                <Stat label="HHI" value={fmtNum(r.concentration.hhi, 0)} sub="0 to 10,000" />
                <Stat label="Level" value={<Pill tone={LEVEL_TONE[r.concentration.level]}>{human(r.concentration.level)}</Pill>} sub="by largest share" />
              </div>
              <ShareBars r={r} />
              <p className="text-xs text-muted">Level is a policy threshold on the largest share: moderate from 10%, high from 25%. HHI is the sum of squared percentage shares.</p>
            </div>
          </Card>
          <Card title="Loss test">{r.loss ? <LossOutcome r={r} /> : <p className="text-sm text-muted">Tick one or more entries in the revenue mix to see the cash outlook without them.</p>}</Card>
          <Card title="Sensitivity to each loss"><SingleLossTable r={r} /></Card>
          <Card title="Save analysis">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[16rem] flex-1"><Field label="Label (optional)" htmlFor="cc-label"><input id="cc-label" className="field" maxLength={120} value={label} onChange={(e) => setLabel(e.target.value)} placeholder={`${scenario?.name} v${scenario?.version}, largest share ${fmtPct(r.concentration.largest.share)}`} /></Field></div>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={save}><Save size={15} aria-hidden />{busy ? "Saving" : "Save analysis"}</button>
            </div>
            {msg ? <div className="mt-3"><Notice tone={msg.ok ? "info" : "bad"} title={msg.ok ? "Saved" : "Not saved"}>{msg.text}</Notice></div> : null}
          </Card>
        </>
      ) : null}

      <Card title={<span className="inline-flex items-center gap-2"><History size={16} aria-hidden />Saved analyses</span>}><SavedList v={v} onLoad={load} /></Card>
    </div>
  );
}

/** Static heading, rendered into the exported HTML so it paints before the venture data loads. */
export function ConcentrationHeader() {
  return (
    <SectionHeader title="Customer concentration" actions={<Link href="/simulator/" className="btn"><ChartLine size={15} aria-hidden />Simulator</Link>}>
      See how much revenue depends on your largest customers or segments, and what the cash outlook looks like if one of them leaves.
    </SectionHeader>
  );
}

export function ConcentrationWorkspace() {
  return <WithVenture>{(v) => <Inner key={v.id} v={v} />}</WithVenture>;
}
