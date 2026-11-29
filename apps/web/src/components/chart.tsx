"use client";
import { useEffect, useRef } from "react";
import { useTheme } from "@/providers/app-providers";

export interface Series { name: string; data: (number | null)[]; kind?: "line" | "bar"; color?: string; area?: boolean; yAxis?: 0 | 1; dashed?: boolean }

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#999";

/**
 * ECharts canvas chart, loaded on demand (tree-shaken core). Charts are decorative summaries: every chart
 * in the app sits next to a captioned data table with the same numbers, so screen readers get the table.
 */
export function Chart({ categories, series, label, height = 300, yFormatter, horizontal }: { categories: string[]; series: Series[]; label: string; height?: number; yFormatter?: (v: number) => string; horizontal?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();
  useEffect(() => {
    let disposed = false;
    let chart: { dispose: () => void; resize: () => void; setOption: (o: unknown) => void } | null = null;
    let ro: ResizeObserver | null = null;
    (async () => {
      const echarts = await import("echarts/core");
      const [{ LineChart, BarChart }, { GridComponent, TooltipComponent, LegendComponent, MarkLineComponent }, { SVGRenderer }] = await Promise.all([import("echarts/charts"), import("echarts/components"), import("echarts/renderers")]);
      echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, SVGRenderer]);
      if (disposed || !ref.current) return;
      chart = echarts.init(ref.current, undefined, { renderer: "svg" });
      const ink = cssVar("--ink-2"), muted = cssVar("--muted"), line = cssVar("--line");
      const col = (c?: string) => (c && c.startsWith("var(") ? cssVar(c.slice(4, -1)) : c);
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const valueAxis = (i: number) => ({ type: "value", position: i ? "right" : "left", axisLabel: { color: muted, fontFamily: "JetBrains Mono Variable, monospace", fontSize: 10, formatter: yFormatter }, splitLine: { show: i === 0, lineStyle: { color: line, type: "dashed" } } });
      const catAxis = { type: "category", data: categories, axisLabel: { color: muted, fontSize: 10 }, axisLine: { lineStyle: { color: line } }, axisTick: { show: false } };
      chart.setOption({
        animation: !reduce,
        textStyle: { fontFamily: "Manrope Variable, sans-serif", color: ink },
        grid: { left: 8, right: series.some((s) => s.yAxis === 1) ? 8 : 16, top: 36, bottom: 8, containLabel: true },
        legend: { top: 0, left: 0, textStyle: { color: ink, fontSize: 11 }, itemWidth: 14, itemHeight: 8 },
        tooltip: { trigger: "axis", backgroundColor: cssVar("--surface"), borderColor: line, textStyle: { color: cssVar("--ink"), fontSize: 12 }, valueFormatter: yFormatter },
        xAxis: horizontal ? valueAxis(0) : catAxis,
        yAxis: horizontal ? { ...catAxis, inverse: true } : series.some((s) => s.yAxis === 1) ? [valueAxis(0), valueAxis(1)] : valueAxis(0),
        series: series.map((s) => ({
          name: s.name, type: s.kind ?? "line", data: s.data, yAxisIndex: horizontal ? 0 : s.yAxis ?? 0, smooth: false, symbol: "none",
          lineStyle: { width: 2, color: col(s.color), type: s.dashed ? "dashed" : "solid" }, itemStyle: { color: col(s.color), borderRadius: 3 },
          areaStyle: s.area ? { color: col(s.color), opacity: 0.12 } : undefined, barMaxWidth: 18,
        })),
      });
      ro = new ResizeObserver(() => chart?.resize());
      ro.observe(ref.current);
    })();
    return () => { disposed = true; ro?.disconnect(); chart?.dispose(); };
  }, [categories, series, yFormatter, horizontal, theme]);
  return <div ref={ref} role="img" aria-label={label} style={{ height }} className="w-full" />;
}
