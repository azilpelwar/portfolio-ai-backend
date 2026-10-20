/**
 * GET /chart handler (#35) — Clerk authorizer, zod query, no Bedrock.
 */
import type { APIGatewayProxyEvent } from 'aws-lambda';
import { ChartPayloadSchema } from '../../src/agent/contract';
import { closeAgentPool } from '../../src/agent/db';
import { handleGetChart } from '../../src/agent/handlers/chart';
import { clearTools, runTool } from '../../src/agent/tools/registry';
import { registerChartTools } from '../../src/agent/tools/registerChartTools';
import {
  closeToolsDb,
  ctxFor,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_SYMBOL,
  TOOLS_USER,
} from '../tools/harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('chart.test: CI=true but shouldRunToolsDb is false');
}

function eventFor(
  query: Record<string, string | undefined>,
  userId?: string,
): APIGatewayProxyEvent {
  return {
    httpMethod: 'GET',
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
      httpMethod: 'GET',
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

  it('scopes user B out of A chart [test]', async () => {
    const res = await handleGetChart(
      eventFor({ kind: 'holdings_bar' }, TOOLS_USER.A),
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as {
      chart: { series: { CAD: Array<{ x: string }> } };
    };
    expect(body.chart.series.CAD.map((p) => p.x)).not.toContain(
      TOOLS_SYMBOL.BONLY,
    );
    expect(JSON.stringify(body)).not.toContain('BONLY');
  });

  it('400 INVALID_INPUT for bad query [test]', async () => {
    const res = await handleGetChart(
      eventFor({ kind: 'not_a_kind' }, TOOLS_USER.A),
    );
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as {
      error: { code: string };
      requestId: string;
    };
    expect(body.error.code).toBe('INVALID_INPUT');
    expect(body.requestId).toBe('req-chart-test');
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

  it('401 without authorizer userId [test]', async () => {
    const res = await handleGetChart(eventFor({ kind: 'net_worth' }));
    expect(res.statusCode).toBe(401);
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
});
