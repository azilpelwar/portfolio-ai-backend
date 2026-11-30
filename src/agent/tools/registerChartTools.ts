/**
 * Register Phase-1 chart tool (#35) on the shared registry.
 */
import { listTools, registerTool } from './registry.js';
import { renderChartTool } from './render_chart.js';

export const CHART_TOOL_NAMES = [renderChartTool.name] as const;

export function registerChartTools(): void {
  const existing = new Set(listTools().map((t) => t.name));
  if (!existing.has(renderChartTool.name)) {
    registerTool(renderChartTool);
  }
}
