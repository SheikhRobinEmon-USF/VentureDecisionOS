"use client";
/**
 * Workspace charts. Each one uses real seed or engine output, one value axis, validated color tokens,
 * direct labels where identity matters, and sits beside a table or summary with the same numbers.
 */
import { useCallback, useMemo } from "react";
import type { Claim, Evidence, ForecastVersion, Readiness, Confidence, AgreementMetrics, RowOut } from "@vdos/domain";
import { axisStyle, baseOption, EChart, type ChartTokens } from "./chart";
import { fmtNum, human } from "@/lib/format";

export const STATE_ORDER = ["VERIFIED", "ESTIMATED", "UNVERIFIED", "HYPOTHESIS", "CONTRADICTED", "MISSING"] as const;
const STATE_LABEL: Record<string, string> = { VERIFIED: "Verified", ESTIMATED: "Estimated", UNVERIFIED: "Unverified", HYPOTHESIS: "Hypothesis", CONTRADICTED: "Contradicted", MISSING: "Missing" };
const legend = (t: ChartTokens) => ({ textStyle: { color: t.ink2, fontSize: 11 }, itemWidth: 12, itemHeight: 8, icon: "roundRect" });
const stateColor = (t: ChartTokens, s: string) => t.state[s as keyof ChartTokens["state"]] ?? t.state.MISSING;

/** Donut of the claim verification mix (requested part-to-whole view; direct labels carry identity). */
export function ClaimMixDonut({ claims, height = 260 }: { claims: Claim[]; height?: number }) {
  const counts = useMemo(() => STATE_ORDER.map((s) => ({ s, n: claims.filter((c) => c.state === s).length })).filter((x) => x.n > 0), [claims]);
  const option = useCallback((t: ChartTokens) => ({
    ...baseOption(t),
    tooltip: { ...baseOption(t).tooltip, trigger: "item", formatter: (p: { name: string; value: number; percent: number }) => `${p.name}: ${p.value} claims (${p.percent}%)` },
    series: [{
      type: "pie", radius: ["52%", "78%"], center: ["50%", "52%"], padAngle: 1.5, minAngle: 4,
      itemStyle: { borderColor: t.gap, borderWidth: 2, borderRadius: 4 },
      label: { color: t.ink, fontSize: 11, formatter: "{b}\n{c}" }, labelLine: { lineStyle: { color: t.axis }, length: 8, length2: 8 },
      data: counts.map((x) => ({ name: STATE_LABEL[x.s], value: x.n, itemStyle: { color: stateColor(t, x.s) } })),
    }],
  }), [counts]);
  return (
    <div className="relative">
      <EChart option={option} height={height} label={`Claim verification mix: ${counts.map((x) => `${STATE_LABEL[x.s]} ${x.n}`).join(", ")}.`} />
      <div aria-hidden className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-2">
        <span className="font-mono text-2xl font-semibold text-ink">{claims.length}</span>
        <span className="text-[0.65rem] tracking-wider text-muted uppercase">claims</span>
      </div>
    </div>
  );
}

/** Treemap: each claim's area is its materiality weight (context claims count as 1), grouped by state. */
export function ClaimTreemap({ claims, height = 320 }: { claims: Claim[]; height?: number }) {
  const option = useCallback((t: ChartTokens) => ({
    ...baseOption(t),
    tooltip: { ...baseOption(t).tooltip, formatter: (p: { data: { id?: string; text?: string; name: string; value: number; material?: boolean } }) => (p.data.text ? `<b>${p.data.id}</b> (${p.data.material ? `material, weight ${p.data.value}` : "context"})<br/>${p.data.text}` : `${p.data.name}: weight ${p.data.value}`) },
    series: [{
      type: "treemap", roam: false, nodeClick: false, breadcrumb: { show: false }, width: "100%", height: "100%", top: 0, left: 0,
      label: { color: "#0b0b0b", fontSize: 10, fontWeight: 600, fontFamily: "JetBrains Mono Variable, monospace", formatter: "{b}", overflow: "truncate", ellipsis: "" },
      upperLabel: { show: true, height: 20, color: t.ink, fontSize: 11, fontWeight: 600, backgroundColor: "transparent" },
      itemStyle: { borderColor: t.gap, borderWidth: 2, gapWidth: 2, borderRadius: 4 },
      levels: [{ itemStyle: { borderWidth: 0, gapWidth: 4 } }, { itemStyle: { gapWidth: 2, borderColor: t.gap }, upperLabel: { show: true } }, {}],
      data: STATE_ORDER.map((s) => {
        const items = claims.filter((c) => c.state === s);
        if (!items.length) return null;
        return {
          name: `${STATE_LABEL[s]} (${items.length})`,
          itemStyle: { color: stateColor(t, s), borderColor: t.gap },
          children: items.map((c) => ({ name: c.id, id: c.id, text: c.text, material: c.material, value: c.material ? Number(c.weight) : 1, itemStyle: { color: stateColor(t, s), opacity: c.material ? 1 : 0.55 }, label: { color: t.ink.toLowerCase() === "#efefef" || s === "UNVERIFIED" ? "#0b0b0b" : "#ffffff" } })),
        };
      }).filter(Boolean),
    }],
  }), [claims]);
  return <EChart option={option} height={height} label={`Treemap of ${claims.length} claims grouped by verification state; area is materiality weight. The claims table lists every claim.`} />;
}

/** Heat map: ventures × claim states, cell = count (sequential, one hue). */
export function StateHeatmap({ rows }: { rows: { name: string; claims: Claim[] }[] }) {
  const data = useMemo(() => rows.flatMap((r, y) => STATE_ORDER.map((s, x) => [x, y, r.claims.filter((c) => c.state === s).length])), [rows]);
  const max = Math.max(1, ...data.map((d) => d[2] as number));
  const option = useCallback((t: ChartTokens) => {
    const dark = t.ink.toLowerCase() === "#efefef";
    // Text on the cell flips with its fill: light fills (high on dark, low on light) take dark ink.
    const ink = (v: number) => ((dark ? v / max >= 0.5 : v / max < 0.5) ? "#0b0b0b" : "#ffffff");
    return {
    ...baseOption(t),
    tooltip: { ...baseOption(t).tooltip, formatter: (p: { value: number[] }) => `${rows[p.value[1]].name}: ${p.value[2]} ${STATE_LABEL[STATE_ORDER[p.value[0]]].toLowerCase()} claims` },
    grid: { left: 8, right: 8, top: 8, bottom: 48, containLabel: true },
    xAxis: { type: "category", data: STATE_ORDER.map((s) => STATE_LABEL[s]), ...axisStyle(t), splitLine: { show: false }, axisLabel: { color: t.ink2, fontSize: 11 } },
    yAxis: { type: "category", data: rows.map((r) => r.name), ...axisStyle(t), splitLine: { show: false }, axisLabel: { color: t.ink, fontSize: 12 } },
    visualMap: { min: 0, max, calculable: false, orient: "horizontal", left: "center", bottom: 0, itemHeight: 120, itemWidth: 10, textStyle: { color: t.ink2, fontSize: 10 }, inRange: { color: t.seq }, text: ["more", "fewer"] },
    series: [{ type: "heatmap", data: data.map((d) => ({ value: d, label: { color: ink(d[2] as number) } })), label: { show: true, fontFamily: "JetBrains Mono Variable, monospace", fontSize: 13, fontWeight: 700 }, itemStyle: { borderColor: t.gap, borderWidth: 2, borderRadius: 4 }, emphasis: { itemStyle: { borderColor: t.ink, borderWidth: 1 } } }],
  };
  }, [data, max, rows]);
  return <EChart option={option} height={Math.max(200, rows.length * 52 + 90)} label={`Heat map of claim counts by verification state for ${rows.length} ventures. The comparison table lists the same counts.`} />;
}

const VERDICTS = ["SUPPORTED", "NOT_SUPPORTED", "CONTESTED", "UNCLEAR", "NONE"] as const;
const VERDICT_STATE: Record<string, keyof ChartTokens["state"]> = { SUPPORTED: "VERIFIED", NOT_SUPPORTED: "CONTRADICTED", CONTESTED: "UNVERIFIED", UNCLEAR: "HYPOTHESIS", NONE: "MISSING" };
const COLS = ["Reviewer A", "Reviewer B", "Skeptic"];
const SHORT: Record<string, string> = { SUPPORTED: "supp.", NOT_SUPPORTED: "not supp.", CONTESTED: "contested", UNCLEAR: "unclear", NONE: "none" };

/** Verdict matrix as a categorical heat map; every cell is labeled with its verdict text. */
export function VerdictHeatmap({ m }: { m: AgreementMetrics }) {
  const rows = m.claims;
  const data = useMemo(() => rows.flatMap((c, y) => [c.a, c.b, c.skeptic].map((v, x) => [x, y, VERDICTS.indexOf((v ?? "NONE") as (typeof VERDICTS)[number])])), [rows]);
  const option = useCallback((t: ChartTokens) => ({
    ...baseOption(t),
    tooltip: { ...baseOption(t).tooltip, formatter: (p: { value: number[] }) => `${rows[p.value[1]].claim_id}, ${COLS[p.value[0]]}: ${human(VERDICTS[p.value[2]])}` },
    grid: { left: 8, right: 8, top: 8, bottom: 40, containLabel: true },
    xAxis: { type: "category", data: COLS, position: "top", ...axisStyle(t), splitLine: { show: false }, axisLabel: { color: t.ink2, fontSize: 11 } },
    yAxis: { type: "category", data: rows.map((r) => r.claim_id), inverse: true, ...axisStyle(t), splitLine: { show: false } },
    visualMap: { type: "piecewise", dimension: 2, orient: "horizontal", left: "center", bottom: 0, itemWidth: 12, itemHeight: 10, textStyle: { color: t.ink2, fontSize: 10 }, pieces: VERDICTS.map((v, i) => ({ value: i, label: human(v), color: t.state[VERDICT_STATE[v]] })) },
    series: [{ type: "heatmap", data, label: { show: true, color: "#fff", fontSize: 10, fontWeight: 600, formatter: (p: { value: number[] }) => SHORT[VERDICTS[p.value[2]]] }, itemStyle: { borderColor: t.gap, borderWidth: 2, borderRadius: 4 } }],
  }), [data, rows]);
  return <EChart option={option} height={Math.max(180, rows.length * 34 + 90)} label={`Verdict heat map for ${rows.length} material claims across reviewer A, reviewer B and the skeptic. The support matrix table lists the same verdicts.`} />;
}

/** A single ratio against a limit: same-ramp meter (no gauge, no donut). */
export function Meter({ label, value, limit, limitLabel }: { label: string; value: string | null; limit: string; limitLabel: string }) {
  const v = value == null ? null : Number(value);
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs"><span className="text-ink-2">{label}</span><span className="font-mono font-semibold text-ink">{v == null ? "n/a" : `${fmtNum(String(v * 100), 1)}%`}</span></div>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v == null ? undefined : Math.round(v * 100)} className="relative h-2.5 rounded-full bg-surface-3">
        {v != null ? <div className="h-full rounded-full bg-[var(--seq-4)]" style={{ width: `${Math.min(100, v * 100)}%` }} /> : null}
        <div aria-hidden className="absolute -inset-y-1 w-0.5 rounded bg-amber" style={{ left: `${Number(limit) * 100}%` }} />
      </div>
      <p className="mt-1 text-[0.68rem] text-muted">{limitLabel}</p>
    </div>
  );
}

export const MAP_INDICATORS = [
  { code: "IT.NET.USER.ZS", label: "Internet use (% of population)", dp: 1 },
  { code: "FX.OWN.TOTL.ZS", label: "Account ownership (% ages 15+)", dp: 1 },
  { code: "NY.GDP.PCAP.CD", label: "GDP per capita (current USD)", dp: 0 },
  { code: "NY.GNP.PCAP.PP.CD", label: "GNI per capita, PPP (intl $)", dp: 0 },
  { code: "SP.POP.TOTL", label: "Population", dp: 0 },
] as const;
const GEO_NAME: Record<string, string> = { US: "United States of America", BD: "Bangladesh" };

const CENTROID: Record<string, [number, number]> = { US: [-98.6, 39.8], BD: [90.35, 23.7] };

/** World map: the two covered countries are filled and marked; every other country is explicitly "no data". */
export function CountryMap({ obs, code, height = 340 }: { obs: Evidence[]; code: string; height?: number }) {
  const meta = MAP_INDICATORS.find((m) => m.code === code)!;
  const pts = useMemo(() => (["US", "BD"] as const).map((c) => ({ c, o: obs.find((e) => e.indicator === code && e.geography === c) })), [obs, code]);
  const option = useCallback((t: ChartTokens) => {
    const known = pts.filter((p) => p.o?.value != null);
    const max = Math.max(...known.map((p) => Number(p.o!.value)), 0);
    const shade = (v: number) => (v >= max ? t.seq[4] : t.seq[2]);
    return {
      ...baseOption(t),
      tooltip: { ...baseOption(t).tooltip, trigger: "item", formatter: (p: { name: string; data?: { value: number[]; period: string; label: string } }) => (p.data ? `${p.data.label}<br/>${meta.label}: <b>${fmtNum(String(p.data.value[2]), meta.dp)}</b> (${p.data.period})` : `${p.name}: no data in this snapshot`) },
      geo: {
        map: "world", roam: false, silent: false, left: 0, right: 0, top: 4, bottom: 4, zoom: 1.12, center: [12, 22], aspectScale: 0.8,
        itemStyle: { areaColor: t.land, borderColor: t.gap, borderWidth: 0.5 }, emphasis: { disabled: true }, select: { disabled: true },
        regions: known.map((p) => ({ name: GEO_NAME[p.c], itemStyle: { areaColor: shade(Number(p.o!.value)) } })),
      },
      series: [{
        type: "scatter", coordinateSystem: "geo", symbolSize: 14, zlevel: 2,
        itemStyle: { color: t.ink, borderColor: t.gap, borderWidth: 2 },
        label: { show: true, position: "right", distance: 8, color: t.ink, fontSize: 12, fontWeight: 600, textBorderColor: t.gap, textBorderWidth: 3, lineHeight: 15, formatter: (p: { data: { label: string; value: number[] } }) => `${p.data.label}\n${fmtNum(String(p.data.value[2]), meta.dp)}` },
        data: known.map((p) => ({ label: p.c === "US" ? "United States" : "Bangladesh", period: p.o!.period, value: [...CENTROID[p.c], Number(p.o!.value)] })),
      }],
    };
  }, [pts, meta]);
  return <EChart map option={option} height={height} label={`World map of ${meta.label}: ${pts.map((p) => `${p.c} ${p.o ? fmtNum(p.o.value, meta.dp) : "missing"}`).join(", ")}. Other countries are not in this snapshot.`} />;
}

/** Bangladesh indexed to the US (US = 100): one axis, emphasis on BD, reference line at parity. */
export function IndexedBars({ obs }: { obs: Evidence[] }) {
  const rows = useMemo(() => MAP_INDICATORS.filter((m) => m.code !== "SP.POP.TOTL").map((m) => {
    const us = obs.find((e) => e.indicator === m.code && e.geography === "US")?.value;
    const bd = obs.find((e) => e.indicator === m.code && e.geography === "BD")?.value;
    return { label: m.label, idx: us && bd ? (Number(bd) / Number(us)) * 100 : null };
  }), [obs]);
  const option = useCallback((t: ChartTokens) => ({
    ...baseOption(t),
    tooltip: { ...baseOption(t).tooltip, trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: number) => (v == null ? "missing" : `${v.toFixed(1)} (US = 100)`) },
    grid: { left: 8, right: 40, top: 8, bottom: 8, containLabel: true },
    xAxis: { type: "value", max: 110, ...axisStyle(t) },
    yAxis: { type: "category", data: rows.map((r) => r.label), inverse: true, ...axisStyle(t), splitLine: { show: false }, axisLabel: { color: t.ink, fontSize: 11, width: 170, overflow: "break" } },
    series: [{
      type: "bar", name: "Bangladesh (US = 100)", data: rows.map((r) => r.idx), barMaxWidth: 16, itemStyle: { color: t.series[1], borderRadius: [0, 4, 4, 0] },
      label: { show: true, position: "right", color: t.ink, fontFamily: "JetBrains Mono Variable, monospace", fontSize: 11, formatter: (p: { value: number }) => (p.value == null ? "missing" : p.value.toFixed(1)) },
      markLine: { symbol: "none", silent: true, lineStyle: { color: t.series[0], width: 2, type: "solid" }, label: { formatter: "US = 100", position: "insideEndTop", color: t.ink2, fontSize: 10 }, data: [{ xAxis: 100 }] },
    }],
  }), [rows]);
  return <EChart option={option} height={230} label={`Bangladesh indexed to the United States (US = 100): ${rows.map((r) => `${r.label} ${r.idx == null ? "missing" : r.idx.toFixed(1)}`).join("; ")}.`} />;
}

/** Monthly flows: three cost components stacked, revenue as a line, all in one currency on one axis. */
export function FlowsChart({ rows, currency }: { rows: RowOut[]; currency: string }) {
  const option = useCallback((t: ChartTokens) => {
    const n = (k: keyof RowOut) => rows.map((r) => Number(r[k]));
    const fmt = (v: number) => fmtNum(String(Math.round(v)), 0);
    const fixedBase = rows.map((r) => Number(r.fixed_costs) - Number(r.step_costs));
    const bar = (name: string, data: number[], color: string, top?: boolean) => ({ name, type: "bar", stack: "cost", data, barMaxWidth: 18, itemStyle: { color, borderColor: t.gap, borderWidth: 1, borderRadius: top ? [4, 4, 0, 0] : 0 }, emphasis: { focus: "series" } });
    return {
      ...baseOption(t),
      legend: { ...legend(t), top: 0, left: 0 },
      tooltip: { ...baseOption(t).tooltip, trigger: "axis", valueFormatter: (v: number) => `${fmt(v)} ${currency}` },
      grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
      xAxis: { type: "category", data: rows.map((r) => `M${r.month}`), ...axisStyle(t), splitLine: { show: false } },
      yAxis: { type: "value", ...axisStyle(t, fmt) },
      series: [
        bar("Variable costs", n("variable_costs"), t.series[0]),
        bar("Fixed costs", fixedBase, t.series[1]),
        bar("Capacity steps", n("step_costs"), t.series[2]),
        bar("Acquisition", n("acquisition_spend"), t.state.HYPOTHESIS, true),
        { name: "Revenue", type: "line", data: n("revenue"), symbol: "circle", symbolSize: 6, showSymbol: false, lineStyle: { width: 2, color: t.ink }, itemStyle: { color: t.ink } },
      ],
    };
  }, [rows, currency]);
  return <EChart option={option} height={300} label={`Monthly revenue line against stacked variable, fixed, capacity-step and acquisition costs in ${currency}. The monthly table lists every value.`} />;
}

/** Single series over time: cash balance as an area, with the zero line marked. */
export function CashChart({ rows, currency }: { rows: RowOut[]; currency: string }) {
  const option = useCallback((t: ChartTokens) => {
    const fmt = (v: number) => fmtNum(String(Math.round(v)), 0);
    return {
      ...baseOption(t),
      tooltip: { ...baseOption(t).tooltip, trigger: "axis", valueFormatter: (v: number) => `${fmt(v)} ${currency}` },
      grid: { left: 8, right: 16, top: 12, bottom: 8, containLabel: true },
      xAxis: { type: "category", data: rows.map((r) => `M${r.month}`), boundaryGap: false, ...axisStyle(t), splitLine: { show: false } },
      yAxis: { type: "value", ...axisStyle(t, fmt) },
      series: [{
        name: "Cash balance", type: "line", data: rows.map((r) => Number(r.cash_end)), symbol: "circle", symbolSize: 6, showSymbol: false,
        lineStyle: { width: 2, color: t.series[0] }, itemStyle: { color: t.series[0] }, areaStyle: { color: t.series[0], opacity: 0.14 },
        markLine: { symbol: "none", silent: true, lineStyle: { color: t.state.CONTRADICTED, type: "dashed", width: 1 }, label: { formatter: "zero cash", position: "insideStartTop", color: t.ink2, fontSize: 10 }, data: [{ yAxis: 0 }] },
      }],
    };
  }, [rows, currency]);
  return <EChart option={option} height={220} label={`Cash balance by month in ${currency}, from ${rows[0]?.cash_start} to ${rows[rows.length - 1]?.cash_end}.`} />;
}

/** Customers: ending base as a line; new and churned per month as bars above and below zero. */
export function CustomersChart({ rows }: { rows: RowOut[] }) {
  const option = useCallback((t: ChartTokens) => ({
    ...baseOption(t),
    legend: { ...legend(t), top: 0, left: 0 },
    tooltip: { ...baseOption(t).tooltip, trigger: "axis", valueFormatter: (v: number) => fmtNum(String(Math.abs(v)), 1) },
    grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: rows.map((r) => `M${r.month}`), ...axisStyle(t), splitLine: { show: false } },
    yAxis: { type: "value", ...axisStyle(t, (v: number) => fmtNum(String(Math.round(v)), 0)) },
    series: [
      { name: "New", type: "bar", stack: "flow", data: rows.map((r) => Number(r.new_customers)), barMaxWidth: 14, itemStyle: { color: t.series[0], borderRadius: [4, 4, 0, 0] } },
      { name: "Churned", type: "bar", stack: "flow", data: rows.map((r) => -Number(r.churned_customers)), barMaxWidth: 14, itemStyle: { color: t.series[1], borderRadius: [0, 0, 4, 4] } },
      { name: "Customers at month end", type: "line", data: rows.map((r) => Number(r.customers_end)), symbol: "circle", symbolSize: 6, showSymbol: false, lineStyle: { width: 2, color: t.ink }, itemStyle: { color: t.ink } },
    ],
  }), [rows]);
  return <EChart option={option} height={240} label="Expected customers at month end as a line, with new customers above zero and churned customers below zero each month." />;
}

/** Forecast probabilities across locked versions (UNCALIBRATED), as a step line. */
export function ForecastLine({ versions }: { versions: ForecastVersion[] }) {
  const option = useCallback((t: ChartTokens) => ({
    ...baseOption(t),
    tooltip: { ...baseOption(t).tooltip, trigger: "axis", valueFormatter: (v: number) => (v == null ? "not entered" : `${(v * 100).toFixed(0)}% (uncalibrated)`) },
    grid: { left: 8, right: 16, top: 12, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: versions.map((v) => `v${v.version_number}`), ...axisStyle(t), splitLine: { show: false } },
    yAxis: { type: "value", min: 0, max: 1, ...axisStyle(t, (v: number) => `${Math.round(v * 100)}%`) },
    series: [{ name: "Probability", type: "line", step: "end", connectNulls: false, data: versions.map((v) => (v.probability == null ? null : Number(v.probability))), symbol: "circle", symbolSize: 8, lineStyle: { width: 2, color: t.series[0] }, itemStyle: { color: t.series[0], borderColor: t.gap, borderWidth: 2 }, label: { show: true, position: "top", color: t.ink, fontSize: 10, formatter: (p: { value: number }) => (p.value == null ? "" : `${Math.round(p.value * 100)}%`) } }],
  }), [versions]);
  return <EChart option={option} height={170} label={`Uncalibrated probability by locked version: ${versions.map((v) => `v${v.version_number} ${v.probability ?? "not entered"}`).join(", ")}.`} />;
}

/** Radar of rubric levels (0 to 4): stated level vs the part that is evidence-backed and counted. */
export function ReadinessRadar({ r }: { r: Readiness }) {
  const option = useCallback((t: ChartTokens) => ({
    ...baseOption(t),
    legend: { ...legend(t), bottom: 0, left: "center" },
    tooltip: { ...baseOption(t).tooltip, trigger: "item" },
    radar: {
      radius: "62%", center: ["50%", "48%"], splitNumber: 4,
      indicator: r.dimensions.map((d) => ({ name: `${d.label.split(" / ")[0].replace("Customer demand", "Demand")}\n(${d.weight})`, max: 4 })),
      axisName: { color: t.ink2, fontSize: 10 }, splitLine: { lineStyle: { color: t.grid } }, splitArea: { show: false }, axisLine: { lineStyle: { color: t.grid } },
    },
    series: [{
      type: "radar", symbolSize: 6,
      data: [
        { name: "Stated level", value: r.dimensions.map((d) => d.level ?? 0), lineStyle: { color: t.ink2, type: "dashed", width: 2 }, itemStyle: { color: t.ink2 }, areaStyle: { opacity: 0 } },
        { name: "Counted (evidence-backed)", value: r.dimensions.map((d) => (d.adequate ? d.level ?? 0 : 0)), lineStyle: { color: t.series[0], width: 2 }, itemStyle: { color: t.series[0] }, areaStyle: { color: t.series[0], opacity: 0.2 } },
      ],
    }],
  }), [r]);
  return <EChart option={option} height={320} label={`Readiness radar, levels 0 to 4 for seven dimensions. Stated: ${r.dimensions.map((d) => `${d.label} ${d.level ?? "none"}`).join("; ")}. Only ${r.dimensions.filter((d) => d.adequate).length} dimensions are evidence-backed and counted.`} />;
}

/** Confidence factors, 0 to 1, one hue, ranked by weight order. */
export function FactorBars({ c }: { c: Confidence }) {
  const option = useCallback((t: ChartTokens) => ({
    ...baseOption(t),
    tooltip: { ...baseOption(t).tooltip, trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { left: 8, right: 36, top: 4, bottom: 4, containLabel: true },
    xAxis: { type: "value", min: 0, max: 1, ...axisStyle(t, (v: number) => v.toFixed(1)) },
    yAxis: { type: "category", inverse: true, data: c.factors.map((f) => `${human(f.key)} (${f.weight})`), ...axisStyle(t), splitLine: { show: false }, axisLabel: { color: t.ink, fontSize: 11 } },
    series: [{ type: "bar", name: "Factor value", data: c.factors.map((f) => Number(f.value)), barMaxWidth: 14, itemStyle: { color: t.series[0], borderRadius: [0, 4, 4, 0] }, label: { show: true, position: "right", color: t.ink, fontSize: 10, fontFamily: "JetBrains Mono Variable, monospace", formatter: (p: { value: number }) => p.value.toFixed(2) } }],
  }), [c]);
  return <EChart option={option} height={220} label={`Evidence confidence factors: ${c.factors.map((f) => `${human(f.key)} ${f.value}`).join(", ")}.`} />;
}
