"use client";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { D, type Evidence, type Venture } from "@vdos/domain";
import { getGateway } from "@/lib/gateway-factory";
import { fmtMoney, fmtNum, fmtPct } from "@/lib/format";
import { WithVenture } from "../page";
import { Chart } from "../chart";
import { CountryMap, IndexedBars, MAP_INDICATORS } from "../viz";
import { Card, DatasetVintageTag, ErrorState, Field, LabelTag, Loading, Notice, SectionHeader, SourceChip, Stat } from "../ui";

const ROWS: { code: string; label: string; dp: number }[] = [
  { code: "PA.NUS.FCRF", label: "Official exchange rate (LCU per USD, period average)", dp: 2 },
  { code: "PA.NUS.PPP", label: "PPP conversion factor, GDP (LCU per international $)", dp: 2 },
  { code: "PA.NUS.PRVT.PP", label: "PPP conversion factor, household consumption", dp: 2 },
  { code: "NY.GDP.PCAP.CD", label: "GDP per capita (current USD)", dp: 0 },
  { code: "NY.GNP.PCAP.PP.CD", label: "GNI per capita, PPP (current international $)", dp: 0 },
  { code: "SP.POP.TOTL", label: "Population, total", dp: 0 },
  { code: "IT.NET.USER.ZS", label: "Individuals using the Internet (% of population)", dp: 1 },
  { code: "FX.OWN.TOTL.ZS", label: "Account ownership, financial institution or mobile money (% ages 15+)", dp: 1 },
];
const NAMES: Record<string, string> = { US: "United States", BD: "Bangladesh" };

function CountryPairComparison({ obs, countries, v }: { obs: Evidence[]; countries: string[]; v: Venture }) {
  const src = v.sources.find((s) => s.kind === "OFFICIAL_API");
  const get = (code: string, c: string) => obs.find((o) => o.indicator === code && o.geography === c);
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
      <table className="data-table">
        <caption>Official indicators with unit and reference year. Missing values are left blank.</caption>
        <thead><tr><th scope="col">Indicator</th>{countries.map((c) => <th key={c} scope="col" className="num">{NAMES[c]}</th>)}</tr></thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.code}>
              <th scope="row" className="font-normal! normal-case! tracking-normal! text-ink! text-[0.84rem]! whitespace-normal!">{r.label}<p className="font-mono text-[0.65rem] text-muted">{r.code}</p></th>
              {countries.map((c) => {
                const o = get(r.code, c);
                return (
                  <td key={c} className="text-right">
                    {o ? <><p className="font-mono text-[0.95rem] text-ink">{fmtNum(o.value, r.dp)}</p><div className="mt-1 flex flex-col items-end gap-1"><DatasetVintageTag period={o.period} /><SourceChip evidence={o} source={src} /></div></> : <span className="text-unverified">missing</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FxVsPpp({ obs }: { obs: Evidence[] }) {
  const fx = obs.find((o) => o.indicator === "PA.NUS.FCRF" && o.geography === "BD");
  const ppp = obs.find((o) => o.indicator === "PA.NUS.PRVT.PP" && o.geography === "BD") ?? obs.find((o) => o.indicator === "PA.NUS.PPP" && o.geography === "BD");
  const [usd, setUsd] = useState("49");
  const [fxOverride, setFxOverride] = useState("");
  const valid = /^\d+(\.\d{1,2})?$/.test(usd);
  const fxRate = fxOverride && /^\d+(\.\d+)?$/.test(fxOverride) ? fxOverride : fx?.value ?? null;
  const calc = (() => {
    if (!valid || !fxRate) return null;
    const billing = new D(usd).times(fxRate);
    const pppEq = ppp?.value ? new D(usd).times(ppp.value) : null;
    const level = ppp?.value ? new D(ppp.value).div(fxRate) : null;
    return { billing: billing.toFixed(2), pppEq: pppEq?.toFixed(2) ?? null, level: level?.toFixed(4) ?? null };
  })();
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
      <div className="space-y-4">
        <Field label="Price in USD per month" htmlFor="fx-usd"><input id="fx-usd" className="field font-mono" inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} aria-invalid={!valid} /></Field>
        {!valid ? <p role="alert" className="text-xs text-contradicted">Enter a non-negative amount with up to 2 decimals.</p> : null}
        <Field label="Exchange rate (1 USD = X BDT)" htmlFor="fx-rate" hint={fx ? `Default: World Bank ${fx.period} annual average, ${fmtNum(fx.value, 4)}. Use a current rate for real pricing.` : "No FX observation available."}>
          <input id="fx-rate" className="field font-mono" inputMode="decimal" placeholder={fx?.value ?? ""} value={fxOverride} onChange={(e) => setFxOverride(e.target.value)} />
        </Field>
      </div>
      <div className="space-y-3">
        {calc ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Stat label="Price at exchange rate" value={fmtMoney(calc.billing, "BDT", 2)} sub={`1 USD = ${fmtNum(fxRate, 4)} BDT`} tone="amber" />
              <Stat label="PPP-adjusted equivalent" value={calc.pppEq ? fmtMoney(calc.pppEq, "BDT", 2) : "missing"} sub="For comparison only" />
            </div>
            <FxPppBars billing={calc.billing} ppp={calc.pppEq} />
            <Notice tone="info" title="Why the numbers differ">
              PPP compares local purchasing power and price levels ({ppp?.period ?? "n/a"}, {ppp?.indicator ?? "missing"}). The ratio PPP / FX is about <b className="font-mono">{calc.level ? fmtPct(calc.level, 1) : "n/a"}</b>, meaning household goods cost roughly that share of their US price at market exchange rates. It does not show what a Bangladeshi business would pay for software; that needs buyer evidence.
            </Notice>
          </>
        ) : <Notice tone="warn" title="Cannot convert">Enter a valid price and exchange rate.</Notice>}
      </div>
    </div>
  );
}

const FX_CATS = ["Billing (nominal FX)", "PPP price-level equivalent"];
const roundFmt = (n: number) => fmtNum(String(Math.round(n)), 0);

function FxPppBars({ billing, ppp }: { billing: string; ppp: string | null }) {
  const series = useMemo(() => [{ name: "BDT per month", kind: "bar" as const, data: [Number(billing), ppp ? Number(ppp) : null], color: "var(--series-1)" }], [billing, ppp]);
  return <Chart horizontal height={120} categories={FX_CATS} series={series} yFormatter={roundFmt} label={`Same USD price in BDT: billing ${billing}, PPP equivalent ${ppp ?? "missing"}.`} />;
}

function UnitEconomics({ v }: { v: Venture }) {
  const results = useQueries({ queries: v.scenarios.map((s) => ({ queryKey: ["compute", s.id, s.inputs], queryFn: () => getGateway().compute(s.inputs) })) });
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
      <table className="data-table">
        <caption>Unit economics for each saved scenario version, in the scenario&apos;s currency.</caption>
        <thead><tr><th scope="col">Scenario</th><th scope="col">Currency</th><th scope="col" className="num">Price / mo</th><th scope="col" className="num">Variable / mo</th><th scope="col" className="num">Contribution margin</th><th scope="col" className="num">Break-even customers</th><th scope="col" className="num">LTV / CAC</th><th scope="col">FX</th></tr></thead>
        <tbody>
          {v.scenarios.map((s, i) => {
            const r = results[i]?.data?.summary;
            return (
              <tr key={s.id}>
                <td><p className="font-semibold">{s.name} <span className="font-mono text-xs text-muted">v{s.version}</span></p><LabelTag label={s.label} /></td>
                <td className="font-mono text-xs">{s.inputs.currency}</td>
                <td className="num">{fmtMoney(s.inputs.price_per_customer_monthly, s.inputs.currency, 2)}</td>
                <td className="num">{fmtMoney(s.inputs.variable_cost_per_customer_monthly, s.inputs.currency, 2)}</td>
                <td className="num">{r ? fmtPct(r.contribution_margin) : "…"}</td>
                <td className="num">{r ? (r.break_even_customers ?? "undefined") : "…"}</td>
                <td className="num">{r ? (r.ltv_to_cac ? `${fmtNum(r.ltv_to_cac, 2)}x` : "undefined") : "…"}</td>
                <td className="text-xs">{r?.usd ? <span className="font-mono">{r.usd.direction}<br /><span className="text-muted">{r.usd.rate_date}</span></span> : s.inputs.currency === "USD" ? "USD base" : <span className="text-unverified">no FX input</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">LTV is estimated as revenue per account x contribution margin / monthly churn. Inputs are simulated unless linked to a claim.</p>
    </div>
  );
}

function Provenance({ v }: { v: Venture }) {
  const s = v.scenarios.find((x) => x.name === "Base") ?? v.scenarios[0];
  if (!s) return null;
  const rows: [string, string, string, string][] = [
    ["Price per customer", s.inputs.price_per_customer_monthly, "per month", "price"],
    ["Variable cost per customer", s.inputs.variable_cost_per_customer_monthly, "per month", "cost"],
    ["Fixed operating costs", s.inputs.fixed_costs_monthly, "per month", "cost"],
    ["CAC per new customer", s.inputs.cac_per_new_customer, "per new customer", "acquisition"],
    ["Monthly churn", s.inputs.monthly_churn_rate, "fraction per month", "retention"],
    ["New customers", s.inputs.new_customers_per_month, "per month", "growth"],
    ["Starting cash", s.inputs.starting_cash, "stock", "cash"],
  ];
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
      <table className="data-table">
        <caption>Inputs to {s.name} v{s.version} with unit, category and source.</caption>
        <thead><tr><th scope="col">Input</th><th scope="col" className="num">Value</th><th scope="col">Unit and frequency</th><th scope="col">Category</th><th scope="col">Source</th></tr></thead>
        <tbody>
          {rows.map(([l, val, unit, cat]) => <tr key={l}><td>{l}</td><td className="num">{l === "Monthly churn" ? fmtPct(val) : fmtNum(val, 2)}</td><td className="text-xs">{l === "Monthly churn" || l === "New customers" ? unit : `${s.inputs.currency} ${unit}`}</td><td className="text-xs">{cat}</td><td><LabelTag label={s.label} /> <span className="text-xs text-muted">estimate, {v.primary_country}</span></td></tr>)}
          <tr><td>FX rate</td><td className="num">{s.inputs.fx?.usd_to_local ? fmtNum(s.inputs.fx.usd_to_local, 4) : s.inputs.currency === "USD" ? "1" : "missing"}</td><td className="text-xs">1 USD = X {s.inputs.currency}</td><td className="text-xs">fx</td><td className="text-xs">{s.inputs.fx?.source_id ? <span className="font-mono">{s.inputs.fx.source_id} ({s.inputs.fx.rate_date})</span> : "not needed"}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

function Inner({ v }: { v: Venture }) {
  const [sel, setSel] = useState<string>(v.countries.length > 1 ? "BOTH" : v.countries[0]);
  const [mapCode, setMapCode] = useState<string>("IT.NET.USER.ZS");
  const countries = sel === "BOTH" ? ["US", "BD"] : [sel];
  const ind = useQuery({ queryKey: ["indicators", "US,BD"], queryFn: () => getGateway().indicators(["US", "BD"]) });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Countries">
        {[["BOTH", "US and Bangladesh"], ["US", "United States"], ["BD", "Bangladesh"]].map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={sel === k} onClick={() => setSel(k)} className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${sel === k ? "border-amber bg-amber-soft text-amber" : "border-line text-muted"}`}>{l}</button>
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card title="Indicator coverage" eyebrow="World Bank" actions={
          <div className="w-56"><label htmlFor="map-ind" className="sr-only">Indicator shown on the map</label><select id="map-ind" className="field py-1.5! text-xs!" value={mapCode} onChange={(e) => setMapCode(e.target.value)}>{MAP_INDICATORS.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}</select></div>
        }>
          {ind.data ? <CountryMap obs={ind.data.observations} code={mapCode} /> : <div className="min-h-[340px]"><Loading /></div>}
          <p className="mt-2 text-xs text-muted">The snapshot covers the United States and Bangladesh only.</p>
        </Card>
        <Card title="Bangladesh relative to the US" eyebrow="Index, US = 100">
          {ind.data ? <IndexedBars obs={ind.data.observations} /> : <div className="min-h-[230px]"><Loading /></div>}
          <p className="mt-2 text-xs text-muted">Shares are compared directly. Per-capita income is shown in current USD and in PPP international dollars, from the same release.</p>
        </Card>
      </div>
      <Card title="Country comparison" eyebrow="World Bank">
        {ind.isLoading ? <div className="min-h-[34rem]"><Loading /></div> : ind.isError ? <ErrorState error={ind.error} retry={() => ind.refetch()} /> : <><CountryPairComparison obs={ind.data!.observations} countries={countries} v={v} /><p className="mt-2 text-xs text-muted">{ind.data!.note} PPP values after 2021 are World Bank extrapolations from the 2021 benchmark.</p></>}
      </Card>
      <Card title="FX versus PPP">{ind.data ? <FxVsPpp obs={ind.data.observations} /> : <div className="min-h-[16rem]"><Loading /></div>}</Card>
      <Card title="Unit economics by scenario"><UnitEconomics v={v} /></Card>
      <Card title="Scenario inputs" eyebrow="Base scenario"><Provenance v={v} /></Card>
    </div>
  );
}

/** Static heading, rendered into the exported HTML so it paints before the venture data loads. */
export function EconomicsHeader() {
  return (
    <SectionHeader title="Economics Lab">
        Official indicators for the United States and Bangladesh, and unit economics for each saved scenario. Prices convert at a dated exchange rate; PPP is shown for comparison only.
    </SectionHeader>
  );
}

export function EconomicsWorkspace() {
  return <WithVenture>{(v) => <Inner v={v} />}</WithVenture>;
}
