/**
 * M6 conversation list, messages, rename, and soft delete.
 */
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { handleConversations } from '../../src/agent/handlers/conversations';
import { closeAgentPool } from '../../src/agent/db';
import {
  closeToolsDb,
  getToolsClient,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_USER,
} from '../tools/harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('conversations.test: CI=true but shouldRunToolsDb is false');
}

const CHART = {
  chartId: 'c1',
  kind: 'holding_price',
  type: 'line',
  title: 'AAPL',
  range: '1M',
  rangeOptions: ['1W', '1M', '3M', '6M', '1Y'],
  params: { symbol: 'AAPL' },
  defaultCurrency: 'CAD',
  series: { CAD: [{ x: '2026-10-15', y: 1 }] },
  valueFormat: 'currency',
  asOf: '2026-10-15',
  footnotes: [],
};

function eventFor(args: {
  method: string;
  resource: string;
  userId: string;
  id?: string;
  body?: unknown;
  cursor?: string;
}): APIGatewayProxyEvent {
  return {
    body: args.body === undefined ? null : JSON.stringify(args.body),
    headers: {},
    multiValueHeaders: {},
    httpMethod: args.method,
    isBase64Encoded: false,
    path: args.resource,
    pathParameters: args.id ? { id: args.id } : null,
    queryStringParameters: args.cursor ? { cursor: args.cursor } : null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    resource: args.resource,
    requestContext: {
      accountId: '123',
      apiId: 'api',
      authorizer: { userId: args.userId },
      protocol: 'HTTP/1.1',
      httpMethod: args.method,
      identity: {} as APIGatewayProxyEvent['requestContext']['identity'],
      path: args.resource,
      stage: 'dev',
      requestId: 'req-m6',
      requestTimeEpoch: Date.now(),
      resourceId: 'res',
      resourcePath: args.resource,
    },
  } as APIGatewayProxyEvent;
}

async function call(args: Parameters<typeof eventFor>[0]): Promise<{
  status: number;
  json: Record<string, unknown> | null;
}> {
  const result: APIGatewayProxyResult = await handleConversations(eventFor(args));
  const json =
    result.body && result.body.length > 0
      ? (JSON.parse(result.body) as Record<string, unknown>)
      : null;
  return { status: result.statusCode, json };
}

(shouldRunToolsDb ? describe : describe.skip)('M6 conversations', () => {
  const ids: string[] = [];

  beforeAll(async () => {
    await seedToolsDb();
  });

  afterAll(async () => {
    const client = getToolsClient();
    if (ids.length > 0) {
      await client.query(`DELETE FROM conversations WHERE id = ANY($1::uuid[])`, [ids]);
    }
    await closeToolsDb();
    await closeAgentPool();
  });

  it('lists newest first, pages at 20, and hides another user [test]', async () => {
    const client = getToolsClient();
    for (let i = 0; i < 21; i += 1) {
      const inserted = await client.query(
        `INSERT INTO conversations (user_id, title, updated_at)
         VALUES ($1, $2, $3::timestamptz)
         RETURNING id::text AS id`,
        [TOOLS_USER.A, `m6 page ${i}`, new Date(Date.UTC(2099, 0, 1, 0, i)).toISOString()],
      );
      ids.push(inserted.rows[0]!.id as string);
    }
    const other = await client.query(
      `INSERT INTO conversations (user_id, title)
       VALUES ($1, 'm6 other')
       RETURNING id::text AS id`,
      [TOOLS_USER.B],
    );
    ids.push(other.rows[0]!.id as string);

    const first = await call({
      method: 'GET',
      resource: '/conversations',
      userId: TOOLS_USER.A,
    });
    expect(first.status).toBe(200);
    const items = first.json?.items as Array<{ title: string }>;
    expect(items).toHaveLength(20);
    expect(items[0]?.title).toBe('m6 page 20');
    expect(JSON.stringify(first.json)).not.toContain('m6 other');
    const next = first.json?.nextCursor;
    expect(typeof next).toBe('string');

    const second = await call({
      method: 'GET',
      resource: '/conversations',
      userId: TOOLS_USER.A,
      cursor: String(next),
    });
    const rest = second.json?.items as Array<{ title: string }>;
    expect(rest.some((item) => item.title === 'm6 page 0')).toBe(true);
  });

  it('returns messages with chart and tool trace, and 404s another user [test]', async () => {
    const client = getToolsClient();
    const created = await client.query(
      `INSERT INTO conversations (user_id, title)
       VALUES ($1, 'm6 messages')
       RETURNING id::text AS id`,
      [TOOLS_USER.A],
    );
    const id = created.rows[0]!.id as string;
    ids.push(id);
    await client.query(
      `INSERT INTO messages (conversation_id, user_id, role, content)
       VALUES
         ($1::uuid, $2, 'user', $3::jsonb),
         ($1::uuid, $2, 'assistant', $4::jsonb),
         ($1::uuid, $2, 'tool', $5::jsonb)`,
      [
        id,
        TOOLS_USER.A,
        JSON.stringify([{ text: 'How is AAPL doing?' }]),
        JSON.stringify([
          { text: 'Here is AAPL.' },
          { toolUse: { toolUseId: 't1', name: 'render_chart', input: { symbol: 'AAPL' } } },
        ]),
        JSON.stringify([
          {
            toolResult: {
              toolUseId: 't1',
              status: 'success',
              content: [{ json: { chart: CHART } }],
            },
          },
        ]),
      ],
    );
    await client.query(
      `INSERT INTO pending_actions (
         user_id, conversation_id, action_type, payload, status, expires_at
       )
       VALUES ($1, $2::uuid, 'add_to_watchlist', $3::jsonb, 'pending', now() + interval '10 minutes')`,
      [TOOLS_USER.A, id, JSON.stringify({ security_id: 1, symbol: 'AAPL', note: null })],
    );

    const own = await call({
      method: 'GET',
      resource: '/conversations/{id}/messages',
      userId: TOOLS_USER.A,
      id,
    });
    expect(own.status).toBe(200);
    const messages = own.json?.messages as Array<{
      role: string;
      text: string;
      charts: Array<{ kind: string }>;
      toolTrace: Array<{ name: string; label: string; status: string }>;
      pendingAction?: { actionType: string; summary: string };
    }>;
    expect(messages.map((item) => item.role)).toEqual(['user', 'assistant']);
    expect(messages[1]?.text).toBe('Here is AAPL.');
    expect(messages[1]?.charts[0]?.kind).toBe('holding_price');
    expect(messages[1]?.toolTrace).toEqual([
      { name: 'render_chart', label: 'Drawing a chart', status: 'ok' },
    ]);
    expect(messages[1]?.pendingAction?.actionType).toBe('add_to_watchlist');
    expect(messages[1]?.pendingAction?.summary).toContain('AAPL');
    expect(JSON.stringify(own.json)).not.toContain('toolUse');

    const other = await call({
      method: 'GET',
      resource: '/conversations/{id}/messages',
      userId: TOOLS_USER.B,
      id,
    });
    expect(other.status).toBe(404);
    expect(other.json?.error).toMatchObject({ code: 'CONVERSATION_NOT_FOUND' });
  });

  it('renames and soft-deletes, and 404s another user [test]', async () => {
    const client = getToolsClient();
    const created = await client.query(
      `INSERT INTO conversations (user_id, title)
       VALUES ($1, 'm6 rename')
       RETURNING id::text AS id`,
      [TOOLS_USER.A],
    );
    const id = created.rows[0]!.id as string;
    ids.push(id);

    const bad = await call({
      method: 'PATCH',
      resource: '/conversations/{id}',
      userId: TOOLS_USER.A,
      id,
      body: { title: '' },
    });
    expect(bad.status).toBe(400);

    const stolen = await call({
      method: 'PATCH',
      resource: '/conversations/{id}',
      userId: TOOLS_USER.B,
      id,
      body: { title: 'nope' },
    });
    expect(stolen.status).toBe(404);

    const renamed = await call({
      method: 'PATCH',
      resource: '/conversations/{id}',
      userId: TOOLS_USER.A,
      id,
      body: { title: 'Renamed chat' },
    });
    expect(renamed.status).toBe(204);
    const row = await client.query(`SELECT title FROM conversations WHERE id = $1::uuid`, [id]);
    expect(row.rows[0]?.title).toBe('Renamed chat');

    const removed = await call({
      method: 'DELETE',
      resource: '/conversations/{id}',
      userId: TOOLS_USER.A,
      id,
    });
    expect(removed.status).toBe(204);
    const again = await call({
      method: 'DELETE',
      resource: '/conversations/{id}',
      userId: TOOLS_USER.A,
      id,
    });
    expect(again.status).toBe(404);
    const listed = await call({
      method: 'GET',
      resource: '/conversations',
      userId: TOOLS_USER.A,
    });
    expect(JSON.stringify(listed.json)).not.toContain('Renamed chat');
  });
});
