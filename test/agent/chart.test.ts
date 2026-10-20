/**
 * GET /chart handler (#35) — Clerk authorizer, zod query, no Bedrock.
 */
import type { APIGatewayProxyEvent } from 'aws-lambda';
import { ChartPayloadSchema } from '../../src/agent/contract';
import { closeAgentPool } from '../../src/agent/db';
import * as buildChartMod from '../../src/agent/charts/buildChart';
import { handleGetChart } from '../../src/agent/handlers/chart';
import { clearTools, runTool } from '../../src/agent/tools/registry';
import { registerChartTools } from '../../src/agent/tools/registerChartTools';
import {
  closeToolsDb,
  ctxFor,
  expectNoOtherUser,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_AS_OF,
  TOOLS_B_DISTINCTIVE_VALUE,
  TOOLS_SYMBOL,
  TOOLS_USER,
} from '../tools/harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('chart.test: CI=true but shouldRunToolsDb is false');
}

function eventFor(
  query: Record<string, string | undefined>,
  userId?: string,
  method: string = 'GET',
): APIGatewayProxyEvent {
  return {
    httpMethod: method,
    path: '/chart',
    queryStringParameters: query,
    headers: {},
    multiValueHeaders: {},
    multiValueQueryStringParameters: null,
    pathParameters: null,
    stageVariables: null,
    body: null,
    isBase64Encoded: false,
    resource: '/chart',
    requestContext: {
      accountId: 'test',
      apiId: 'test',
      authorizer: userId ? { userId } : {},
      protocol: 'HTTP/1.1',
      httpMethod: method,
      identity: {} as APIGatewayProxyEvent['requestContext']['identity'],
      path: '/chart',
      stage: 'test',
      requestId: 'req-chart-test',
      requestTimeEpoch: Date.now(),
      resourceId: 'res',
      resourcePath: '/chart',
    },
  } as APIGatewayProxyEvent;
}

(shouldRunToolsDb ? describe : describe.skip)('GET /chart', () => {
  beforeAll(async () => {
    await seedToolsDb();
    clearTools();
    registerChartTools();
  });

  afterAll(async () => {
    await closeToolsDb();
    await closeAgentPool();
    clearTools();
  });

  it('returns { chart } for net_worth with no Bedrock [test]', async () => {
    const res = await handleGetChart(
      eventFor({ kind: 'net_worth', range: '1M' }, TOOLS_USER.A),
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { chart: unknown };
    const chart = ChartPayloadSchema.parse(body.chart);
    expect(chart.kind).toBe('net_worth');
    expect(chart.series.CAD!.length).toBeGreaterThan(0);
    expect(JSON.stringify(res)).not.toMatch(/bedrock|InvokeModel/i);
  });

  it('OPTIONS returns 204 with empty body [Lead/N29]', async () => {
    const res = await handleGetChart(eventFor({}, undefined, 'OPTIONS'));
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe('');
  });

  it('scopes A/B with expectNoOtherUser and positive values [B5]', async () => {
    const asA = await handleGetChart(
      eventFor({ kind: 'holdings_bar' }, TOOLS_USER.A),
    );
    expect(asA.statusCode).toBe(200);
    const bodyA = JSON.parse(asA.body) as { chart: unknown };
    const chartA = ChartPayloadSchema.parse(bodyA.chart);
    expect(chartA.series.CAD![0]).toEqual({ x: 'TAAPL', y: 2584 });
    expectNoOtherUser(bodyA, 'B', { scope: 'all' });

    const asB = await handleGetChart(
      eventFor({ kind: 'holdings_bar' }, TOOLS_USER.B),
    );
    expect(asB.statusCode).toBe(200);
    const bodyB = JSON.parse(asB.body) as { chart: unknown };
    const chartB = ChartPayloadSchema.parse(bodyB.chart);
    const bOnly = chartB.series.USD!.find((p) => p.x === TOOLS_SYMBOL.BONLY);
    expect(bOnly?.y).toBeCloseTo(TOOLS_B_DISTINCTIVE_VALUE, 2);
    expectNoOtherUser(bodyB, 'A', { scope: 'owned' });
  });

  it('parity with render_chart for user-scoped holdings_bar [B5]', async () => {
    const tool = (await runTool(
      'render_chart',
      { kind: 'holdings_bar' },
      ctxFor('A', 'CAD'),
    )) as { chart: { chartId: string } };
    const http = await handleGetChart(
      eventFor({ kind: 'holdings_bar' }, TOOLS_USER.A),
    );
    expect(http.statusCode).toBe(200);
    const body = JSON.parse(http.body) as { chart: { chartId: string } };
    expect({ ...tool.chart, chartId: 'x' }).toEqual({
      ...body.chart,
      chartId: 'x',
    });
  });

  it('400 INVALID_INPUT for bad query / range / groupBy / benchmark / fx [B5]', async () => {
    const cases: Array<Record<string, string>> = [
      { kind: 'not_a_kind' },
      { kind: 'net_worth', range: '2Y' },
      { kind: 'allocation' },
      { kind: 'net_worth_vs_benchmark' },
      { kind: 'fx_rate', symbol: 'USDINR' },
    ];
    for (const query of cases) {
      const res = await handleGetChart(eventFor(query, TOOLS_USER.A));
      expect(res.statusCode).toBe(400);
      const body = JSON.parse(res.body) as {
        error: { code: string };
        requestId: string;
      };
      expect(body.error.code).toBe('INVALID_INPUT');
      expect(body.requestId).toBe('req-chart-test');
    }
  });

  it('404 UNKNOWN_SYMBOL [test]', async () => {
    const res = await handleGetChart(
      eventFor(
        { kind: 'holding_price', symbol: 'NOTAREALTICKER' },
        TOOLS_USER.A,
      ),
    );
    expect(res.statusCode).toBe(404);
    const body = JSON.parse(res.body) as { error: { code: string } };
    expect(body.error.code).toBe('UNKNOWN_SYMBOL');
  });

  it('400 INVALID_INPUT for AMBIGUOUS dual-listed symbol [test]', async () => {
    const res = await handleGetChart(
      eventFor(
        { kind: 'holding_price', symbol: TOOLS_SYMBOL.SHOP },
        TOOLS_USER.A,
      ),
    );
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: { code: string } };
    expect(body.error.code).toBe('INVALID_INPUT');
  });

  it('401 body shape UNAUTHORIZED [B5]', async () => {
    const res = await handleGetChart(eventFor({ kind: 'net_worth' }));
    expect(res.statusCode).toBe(401);
    const body = JSON.parse(res.body) as {
      error: { code: string };
      requestId: string;
    };
    expect(body.error.code).toBe('UNAUTHORIZED');
    expect(body.requestId).toBe('req-chart-test');
  });

  it('500 INTERNAL with generic message when builder throws [B5/N27]', async () => {
    const spy = jest
      .spyOn(buildChartMod, 'buildChart')
      .mockRejectedValueOnce(new TypeError('boom sql leaked'));
    const logSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await handleGetChart(
        eventFor({ kind: 'net_worth', range: '1M' }, TOOLS_USER.A),
      );
      expect(res.statusCode).toBe(500);
      const body = JSON.parse(res.body) as {
        error: { code: string; message: string };
        requestId: string;
      };
      expect(body.error.code).toBe('INTERNAL');
      expect(body.error.message).toBe('Data is temporarily unavailable.');
      expect(JSON.stringify(body)).not.toMatch(/boom|sql leaked/i);
      expect(logSpy).toHaveBeenCalled();
      const logged = String(logSpy.mock.calls[0]![0]);
      expect(logged).toContain('req-chart-test');
      expect(logged).toContain('INTERNAL');
      expect(logged).toContain('TypeError');
      expect(logged).not.toMatch(/user_tools|boom sql/i);
    } finally {
      spy.mockRestore();
      logSpy.mockRestore();
    }
  });

  it('dual-listed TSHOP.TO round-trip via GET /chart [B5]', async () => {
    const res = await handleGetChart(
      eventFor(
        { kind: 'holding_price', symbol: 'TSHOP.TO', range: '3M' },
        TOOLS_USER.A,
      ),
    );
    expect(res.statusCode).toBe(200);
    const chart = ChartPayloadSchema.parse(
      (JSON.parse(res.body) as { chart: unknown }).chart,
    );
    expect(chart.params.symbol).toBe('TSHOP.TO');
    expect(Object.keys(chart.series)).toEqual(['CAD']);
    expect(chart.series.CAD!.find((p) => p.x === TOOLS_AS_OF)?.y).toBeCloseTo(
      110,
      2,
    );
  });

  it('matches render_chart payload except chartId [test]', async () => {
    const tool = (await runTool(
      'render_chart',
      { kind: 'fx_rate', symbol: 'USD/CAD', range: '1W' },
      ctxFor('A', 'CAD'),
    )) as { chart: { chartId: string } };
    const http = await handleGetChart(
      eventFor(
        { kind: 'fx_rate', symbol: 'USD/CAD', range: '1W' },
        TOOLS_USER.A,
      ),
    );
    expect(http.statusCode).toBe(200);
    const body = JSON.parse(http.body) as { chart: { chartId: string } };
    expect({ ...tool.chart, chartId: 'x' }).toEqual({
      ...body.chart,
      chartId: 'x',
    });
  });

  it('GET /chart ranks holdings_bar in CAD with no contract currency [Lead]', async () => {
    const res = await handleGetChart(
      eventFor({ kind: 'holdings_bar' }, TOOLS_USER.A),
    );
    const chart = ChartPayloadSchema.parse(
      (JSON.parse(res.body) as { chart: unknown }).chart,
    );
    expect(chart.defaultCurrency).toBe('CAD');
    expect(chart.series.CAD![0]!.x).toBe('TAAPL');
    // Series still carries all three currencies.
    expect(Object.keys(chart.series).sort()).toEqual(['CAD', 'INR', 'USD']);
  });
});
