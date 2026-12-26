"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "@/providers/app-providers";

/** Chart tokens resolved from CSS custom properties, so light and dark are each their own validated steps. */
export interface ChartTokens {
  ink: string; ink2: string; grid: string; axis: string; gap: string; land: string; surface: string;
  state: Record<"VERIFIED" | "ESTIMATED" | "UNVERIFIED" | "HYPOTHESIS" | "CONTRADICTED" | "MISSING", string>;
  series: [string, string, string];
  seq: string[];
  reduceMotion: boolean;
}

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
export const resolveColor = (c?: string) => (c && c.startsWith("var(") ? cssVar(c.slice(4, -1)) : c);

function readTokens(): ChartTokens {
  return {
    ink: cssVar("--chart-ink"), ink2: cssVar("--chart-ink-2"), grid: cssVar("--chart-grid"), axis: cssVar("--chart-axis"), gap: cssVar("--chart-gap"), land: cssVar("--geo-land"), surface: cssVar("--surface"),
    state: { VERIFIED: cssVar("--state-verified"), ESTIMATED: cssVar("--state-estimated"), UNVERIFIED: cssVar("--state-unverified"), HYPOTHESIS: cssVar("--state-hypothesis"), CONTRADICTED: cssVar("--state-contradicted"), MISSING: cssVar("--state-missing") },
    series: [cssVar("--series-1"), cssVar("--series-2"), cssVar("--series-3")],
    seq: [1, 2, 3, 4, 5, 6].map((i) => cssVar(`--seq-${i}`)),
    reduceMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  };
}

/** Shared tooltip and text styling: values in text inks, never in series colors. */
export const baseOption = (t: ChartTokens) => ({
  animation: !t.reduceMotion,
  animationDuration: 450,
  textStyle: { fontFamily: "Manrope Variable, sans-serif", color: t.ink2 },
  tooltip: { backgroundColor: t.surface, borderColor: t.axis, borderWidth: 1, textStyle: { color: t.ink, fontSize: 12 }, extraCssText: "border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.25);" },
});

export const axisStyle = (t: ChartTokens, fmt?: (v: number) => string) => ({
  axisLabel: { color: t.ink2, fontFamily: "JetBrains Mono Variable, monospace", fontSize: 10, formatter: fmt },
  axisLine: { lineStyle: { color: t.axis } },
  axisTick: { show: false },
  splitLine: { lineStyle: { color: t.grid, type: "dashed" as const } },
});

type Option = Record<string, unknown>;
let mapPromise: Promise<void> | null = null;

/** Loads and registers world geometry once (only pages with a map pay for it). */
async function ensureWorldMap(echarts: typeof import("echarts/core")) {
  mapPromise ??= (async () => {
    const [{ feature }, { asset }] = await Promise.all([import("topojson-client"), import("@/lib/config")]);
    const topo = await (await fetch(asset("/geo/countries-110m.json"))).json();
    type Geom = { type: string; coordinates: number[][][] | number[][][][] };
    const fc = feature(topo, topo.objects.countries) as unknown as { features: { properties: { name: string }; geometry: Geom }[] };
    fc.features = fc.features.filter((f) => f.properties.name !== "Antarctica");
    // Drop the small polygon pieces that wrap across the antimeridian (eastern Russia, Fiji); they draw as stray lines.
    for (const f of fc.features) {
      if (f.geometry?.type !== "MultiPolygon") continue;
      const polys = f.geometry.coordinates as number[][][][];
      const crosses = polys.some((p) => p[0].some(([x]) => x > 170)) && polys.some((p) => p[0].some(([x]) => x < -170));
      if (crosses) f.geometry.coordinates = polys.filter((p) => !p[0].some(([x]) => x < -169));
    }
    echarts.registerMap("world", fc as unknown as Parameters<typeof echarts.registerMap>[1]);
  })();
  return mapPromise;
}

/**
 * ECharts (SVG renderer, tree-shaken, loaded on demand). Every chart in the app sits next to a captioned
 * table or text summary with the same numbers, so the canvas is an image with a descriptive label.
 */
export function EChart({ option, label, height = 300, map = false, className }: { option: (t: ChartTokens) => Option; label: string; height?: number; map?: boolean; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();
  // ECharts is large; load and draw it only when the chart is near the viewport, so charts further
  // down the page do not block the main thread while the page first loads.
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: "300px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near) return;
    let disposed = false;
    let chart: { dispose: () => void; resize: () => void; setOption: (o: unknown, notMerge?: boolean) => void } | null = null;
    let ro: ResizeObserver | null = null;
    (async () => {
      const { echarts } = await import("./echarts-setup");
      if (map) await ensureWorldMap(echarts);
      if (disposed || !ref.current) return;
      chart = echarts.init(ref.current, undefined, { renderer: "svg" });
      chart.setOption(option(readTokens()), true);
      ro = new ResizeObserver(() => chart?.resize());
      ro.observe(ref.current);
    })();
    return () => { disposed = true; ro?.disconnect(); chart?.dispose(); };
  }, [option, map, theme, near]);
  return <div ref={ref} role="img" aria-label={label} style={{ height }} className={className ?? "w-full"} />;
}

export interface Series { name: string; data: (number | null)[]; kind?: "line" | "bar"; color?: string; area?: boolean; dashed?: boolean; stack?: string }

/** Cartesian line/bar helper on ONE value axis (never dual-axis). */
export function Chart({ categories, series, label, height = 300, yFormatter, horizontal }: { categories: string[]; series: Series[]; label: string; height?: number; yFormatter?: (v: number) => string; horizontal?: boolean }) {
  const build = (t: ChartTokens): Option => {
    const value = { type: "value", ...axisStyle(t, yFormatter) };
    const cat = { type: "category", data: categories, ...axisStyle(t), splitLine: { show: false } };
    return {
      ...baseOption(t),
      grid: { left: 8, right: 16, top: series.length > 1 ? 36 : 12, bottom: 8, containLabel: true },
      legend: series.length > 1 ? { top: 0, left: 0, textStyle: { color: t.ink2, fontSize: 11 }, itemWidth: 14, itemHeight: 8, icon: "roundRect" } : undefined,
      tooltip: { ...baseOption(t).tooltip, trigger: "axis", axisPointer: { type: horizontal ? "shadow" : "line", lineStyle: { color: t.axis } }, valueFormatter: yFormatter },
      xAxis: horizontal ? value : cat,
      yAxis: horizontal ? { ...cat, inverse: true } : value,
      series: series.map((s) => ({
        name: s.name, type: s.kind ?? "line", data: s.data, stack: s.stack, smooth: false, symbol: "circle", symbolSize: 6, showSymbol: false,
        lineStyle: { width: 2, color: resolveColor(s.color), type: s.dashed ? "dashed" : "solid" },
        itemStyle: { color: resolveColor(s.color), borderRadius: horizontal ? [0, 4, 4, 0] : s.stack ? 0 : [4, 4, 0, 0], borderColor: t.gap, borderWidth: s.kind === "bar" ? 1 : 0 },
        areaStyle: s.area ? { color: resolveColor(s.color), opacity: 0.14 } : undefined,
        barMaxWidth: 18, emphasis: { focus: "series" },
      })),
    };
  };
  // Stable identity per data so the chart is not rebuilt on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const option = useMemo(() => build, [categories, series, yFormatter, horizontal]);
  return <EChart option={option} label={label} height={height} />;
}

