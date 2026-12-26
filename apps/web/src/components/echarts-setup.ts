/**
 * The only ECharts entry point. Static named imports let the bundler drop every chart type and
 * component the app does not use (a dynamic import of the "echarts/charts" barrel keeps all of them).
 * Loaded on demand by chart.tsx.
 */
import { BarChart, GaugeChart, HeatmapChart, LineChart, MapChart, PieChart, RadarChart, ScatterChart, TreemapChart } from "echarts/charts";
import { GeoComponent, GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, RadarComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { SVGRenderer } from "echarts/renderers";

echarts.use([
  LineChart, BarChart, PieChart, TreemapChart, HeatmapChart, RadarChart, MapChart, GaugeChart, ScatterChart,
  GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, VisualMapComponent, GeoComponent, RadarComponent, SVGRenderer,
]);

export { echarts };
