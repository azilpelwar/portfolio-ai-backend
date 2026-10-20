import { ChartPayloadSchema, type ChartPayload } from '../contract.js';

export type ModelChartSummary = {
  chartId: string;
  kind: string;
  title: string;
  asOf: string;
  pointCount: number;
};

/**
 * The model receives chartId/kind/title/asOf/pointCount only.
 * The full ChartPayload is streamed to the client as a chart event.
 */
export function splitChartForModel(result: unknown): {
  forModel: unknown;
  chart: ChartPayload | null;
} {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    return { forModel: result, chart: null };
  }
  const rec = result as Record<string, unknown>;
  if (!('chart' in rec)) {
    return { forModel: result, chart: null };
  }
  const parsed = ChartPayloadSchema.safeParse(rec.chart);
  const { chart: _chart, ...rest } = rec;
  void _chart;
  return {
    forModel: rest,
    chart: parsed.success ? parsed.data : null,
  };
}

export function isToolError(result: unknown): boolean {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    return false;
  }
  const error = (result as { error?: unknown }).error;
  return !!error && typeof error === 'object';
}
