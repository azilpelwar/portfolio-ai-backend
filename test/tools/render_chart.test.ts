/**
 * render_chart + shared builder coverage (#35).
 */
import { ChartPayloadSchema } from '../../src/agent/contract';
import { clearTools, runTool } from '../../src/agent/tools/registry';
import { registerChartTools } from '../../src/agent/tools/registerChartTools';
import { renderChartTool } from '../../src/agent/tools/render_chart';
import { buildChart } from '../../src/agent/charts/buildChart';
import { collapsePieSlices } from '../../src/agent/charts/pie';
import {
  closeToolsDb,
  ctxFor,
  expectAsOf,
  expectInvalidInput,
  expectNoOtherUser,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_AS_OF,
  TOOLS_B_DISTINCTIVE_VALUE,
  TOOLS_SYMBOL,
} from './harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('render_chart.test: CI=true but shouldRunToolsDb is false');
}

type RenderResult = {
  chartId: string;
  kind: string;
  title: string;
  asOf: string;
  pointCount: number;
  chart: unknown;
  error?: { code: string; options?: unknown[] };
};

(shouldRunToolsDb ? describe : describe.skip)('render_chart', () => {
  beforeAll(async () => {
    await seedToolsDb();
    clearTools();
    registerChartTools();
  });

  afterAll(async () => {
    await closeToolsDb();
    clearTools();
  });

  async function render(
    input: Record<string, unknown>,
    user: 'A' | 'B' = 'A',
  ): Promise<RenderResult> {
    return (await runTool(
      'render_chart',
      input,
      ctxFor(user, user === 'B' ? 'USD' : 'CAD'),
    )) as RenderResult;
  }

  it('net_worth returns ChartPayload with USD/CAD/INR series [test]', async () => {
    const result = await render({ kind: 'net_worth', range: '1M' });
    expect(result.error).toBeUndefined();
    expectAsOf(result);
    expect(result.kind).toBe('net_worth');
    expect(result.pointCount).toBeGreaterThan(0);
    // Model-facing result has no series at top level.
    expect(result).not.toHaveProperty('series');

    const chart = ChartPayloadSchema.parse(result.chart);
    expect(chart.kind).toBe('net_worth');
    expect(chart.type).toBe('line');
    expect(chart.range).toBe('1M');
    expect(chart.rangeOptions).toEqual(['1W', '1M', '3M', '6M', '1Y']);
    expect(Object.keys(chart.series).sort()).toEqual(['CAD', 'INR', 'USD']);
    expect(chart.series.CAD!.length).toBeGreaterThan(0);
    expect(chart.asOf).toBe(TOOLS_AS_OF);
    expectNoOtherUser(result, 'B', { scope: 'all' });
  });

  it('holding_price is one-key native series [test]', async () => {
    const result = await render({
      kind: 'holding_price',
      symbol: TOOLS_SYMBOL.AAPL,
      range: '1M',
    });
    const chart = ChartPayloadSchema.parse(result.chart);
    expect(chart.type).toBe('line');
    expect(Object.keys(chart.series)).toEqual(['USD']);
    expect(chart.defaultCurrency).toBe('USD');
    expect(chart.params.symbol).toBe(TOOLS_SYMBOL.AAPL);
    expect(chart.series.USD!.length).toBeGreaterThan(0);
  });

  it('holding_value converts across USD/CAD/INR [test]', async () => {
    const result = await render({
      kind: 'holding_value',
      symbol: TOOLS_SYMBOL.AAPL,
      range: '1M',
    });
    const chart = ChartPayloadSchema.parse(result.chart);
    expect(chart.type).toBe('line');
    expect(Object.keys(chart.series).sort()).toEqual(['CAD', 'INR', 'USD']);
    const lastUsd = chart.series.USD![chart.series.USD!.length - 1]!;
    const lastCad = chart.series.CAD![chart.series.CAD!.length - 1]!;
    // 10 shares × 190 × 1.36 = 2584
    expect(lastUsd.y).toBeCloseTo(1900, 2);
    expect(lastCad.y).toBeCloseTo(2584, 2);
  });

  it('allocation pie collapses 9+ slices to top 7 + Other [test]', () => {
    const slices = Array.from({ length: 9 }, (_, i) => ({
      key: `S${i}`,
      value: 100 - i,
    }));
    const collapsed = collapsePieSlices(slices);
    expect(collapsed).toHaveLength(8);
    expect(collapsed[collapsed.length - 1]!.key).toBe('Other');
    expect(collapsePieSlices(slices.slice(0, 5))).toHaveLength(5);
  });

  it('allocation by sector uses effective_sector and scopes users [test]', async () => {
    const result = await render({
      kind: 'allocation',
      groupBy: 'sector',
    });
    const chart = ChartPayloadSchema.parse(result.chart);
    expect(chart.type).toBe('pie');
    expect(chart.range).toBeNull();
    expect(chart.rangeOptions).toEqual([]);
    expect(chart.series.CAD!.map((p) => p.x)).toEqual(
      expect.arrayContaining(['ETF / Fund', 'Unclassified']),
    );
    expectNoOtherUser(result, 'B', { scope: 'all' });
  });

  it('holdings_bar ranks top holdings by value [test]', async () => {
    const result = await render({ kind: 'holdings_bar' });
    const chart = ChartPayloadSchema.parse(result.chart);
    expect(chart.type).toBe('bar');
    expect(chart.range).toBeNull();
    expect(chart.series.CAD!.length).toBeGreaterThan(0);
    expect(chart.series.CAD!.length).toBeLessThanOrEqual(10);
    // Highest CAD value is TAAPL (2584).
    expect(chart.series.CAD![0]!.x).toBe(TOOLS_SYMBOL.AAPL);
    expect(chart.series.CAD![0]!.y).toBeCloseTo(2584, 2);
    expectNoOtherUser(result, 'B', { scope: 'all' });
  });

  it('fx_rate uses BASE/QUOTE symbol with quote-key series [test]', async () => {
    const result = await render({
      kind: 'fx_rate',
      symbol: 'USD/INR',
      range: '1M',
    });
    const chart = ChartPayloadSchema.parse(result.chart);
    expect(chart.type).toBe('line');
    expect(Object.keys(chart.series)).toEqual(['INR']);
    expect(chart.defaultCurrency).toBe('INR');
    expect(chart.params.symbol).toBe('USD/INR');
    expect(chart.valueFormat).toBe('currency');
    const onAsOf = chart.series.INR!.find((p) => p.x === TOOLS_AS_OF);
    expect(onAsOf?.y).toBeCloseTo(83.5, 8);
  });

  it('net_worth_vs_benchmark → INVALID_INPUT [test]', async () => {
    const result = await render({ kind: 'net_worth_vs_benchmark' });
    expect(result.error?.code).toBe('INVALID_INPUT');
  });

  it('AMBIGUOUS_SYMBOL on dual-listed ticker [test]', async () => {
    const result = await render({
      kind: 'holding_price',
      symbol: TOOLS_SYMBOL.SHOP,
    });
    expect(result.error?.code).toBe('AMBIGUOUS_SYMBOL');
    expect(result.error?.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ retryAs: `${TOOLS_SYMBOL.SHOP}.TO` }),
      ]),
    );
  });

  it('empty user → empty series + footnote [test]', async () => {
    const result = (await runTool(
      'render_chart',
      { kind: 'net_worth', range: '1M' },
      { ...ctxFor('A'), userId: 'user_tools_empty_no_holdings' },
    )) as RenderResult;
    const chart = ChartPayloadSchema.parse(result.chart);
    expect(chart.series.CAD).toEqual([]);
    expect(chart.footnotes.join(' ')).toMatch(/no net worth/i);
  });

  it('B holdings_bar shows distinctive BONLY; A markers absent [test]', async () => {
    const result = await render({ kind: 'holdings_bar' }, 'B');
    const chart = ChartPayloadSchema.parse(result.chart);
    expect(chart.series.USD!.map((p) => p.x)).toContain(TOOLS_SYMBOL.BONLY);
    const b = chart.series.USD!.find((p) => p.x === TOOLS_SYMBOL.BONLY);
    expect(b?.y).toBeCloseTo(TOOLS_B_DISTINCTIVE_VALUE, 2);
    expectNoOtherUser(result, 'A', { scope: 'owned' });
  });

  it('rejects userId in input [test]', async () => {
    await expectInvalidInput(renderChartTool, {
      kind: 'net_worth',
      userId: 'nope',
    });
  });

  it('render_chart and buildChart match except chartId [test]', async () => {
    const toolResult = await render({ kind: 'allocation', groupBy: 'currency' });
    const built = await buildChart(
      { kind: 'allocation', groupBy: 'currency' },
      {
        userId: ctxFor('A').userId,
        displayCurrency: 'CAD',
        db: ctxFor('A').db,
      },
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const a = ChartPayloadSchema.parse(toolResult.chart);
    const b = built.chart;
    expect({ ...a, chartId: 'x' }).toEqual({ ...b, chartId: 'x' });
  });
});

describe('collapsePieSlices unit', () => {
  it('keeps ≤8 unchanged and collapses 9+', () => {
    expect(collapsePieSlices([{ key: 'A', value: 1 }])).toEqual([
      { key: 'A', value: 1 },
    ]);
    const nine = Array.from({ length: 9 }, (_, i) => ({
      key: `k${i}`,
      value: 10 - i,
    }));
    const out = collapsePieSlices(nine);
    expect(out).toHaveLength(8);
    expect(out[7]!.key).toBe('Other');
    // values 10..2 → head 10..4 (7), rest 3+2 = 5
    expect(out[7]!.value).toBe(5);
  });
});

