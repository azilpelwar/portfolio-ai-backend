/**
 * POST /chat/confirm against the disposable tools database.
 */
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { handleConfirm } from '../../src/agent/handlers/confirm';
import { closeAgentPool } from '../../src/agent/db';
import {
  closeToolsDb,
  ctxFor,
  getToolsClient,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_USER,
} from '../tools/harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('confirm.test: CI=true but shouldRunToolsDb is false');
}

function eventFor(
  userId: string,
  body: unknown,
): APIGatewayProxyEvent {
  return {
    body: JSON.stringify(body),
    headers: {},
    multiValueHeaders: {},
    httpMethod: 'POST',
    isBase64Encoded: false,
    path: '/chat/confirm',
    pathParameters: null,
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    resource: '/chat/confirm',
    requestContext: {
      accountId: '123',
      apiId: 'api',
      authorizer: { userId },
      protocol: 'HTTP/1.1',
      httpMethod: 'POST',
      identity: {} as APIGatewayProxyEvent['requestContext']['identity'],
      path: '/chat/confirm',
      stage: 'dev',
      requestId: 'req-confirm',
      requestTimeEpoch: Date.now(),
      resourceId: 'res',
      resourcePath: '/chat/confirm',
    },
  } as APIGatewayProxyEvent;
}

async function insertPending(args: {
  userId: string;
  conversationId: string;
  actionType: string;
  symbol: string;
  securityId: number;
  expiresSql?: string;
}): Promise<string> {
  const client = getToolsClient();
  const result = await client.query(
    `INSERT INTO pending_actions (
       user_id, conversation_id, action_type, payload, status, expires_at
     )
     VALUES (
       $1, $2::uuid, $3, $4::jsonb, 'pending', ${args.expiresSql ?? "now() + interval '10 minutes'"}
     )
     RETURNING id::text AS id`,
    [
      args.userId,
      args.conversationId,
      args.actionType,
      JSON.stringify({
        security_id: args.securityId,
        symbol: args.symbol,
        note: null,
      }),
    ],
  );
  return (result.rows[0] as { id: string }).id;
}

async function securityId(symbol: string, market: string): Promise<number> {
  const client = getToolsClient();
  const result = await client.query(
    `SELECT id FROM securities WHERE symbol = $1 AND market = $2`,
    [symbol, market],
  );
  return Number((result.rows[0] as { id: number }).id);
}

(shouldRunToolsDb ? describe : describe.skip)('POST /chat/confirm', () => {
  beforeAll(async () => {
    await seedToolsDb();
  });

  afterAll(async () => {
    await closeToolsDb();
    await closeAgentPool();
  });

  async function confirm(
    userId: string,
    body: unknown,
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    const result: APIGatewayProxyResult = await handleConfirm(
      eventFor(userId, body),
    );
    return {
      status: result.statusCode,
      json: JSON.parse(result.body) as Record<string, unknown>,
    };
  }

  it('confirm is idempotent and does not insert twice [test]', async () => {
    const id = await securityId('TINFY', 'IN');
    const pendingId = await insertPending({
      userId: TOOLS_USER.A,
      conversationId: ctxFor('A').conversationId,
      actionType: 'add_to_watchlist',
      symbol: 'TINFY',
      securityId: id,
    });
    const first = await confirm(TOOLS_USER.A, {
      pendingActionId: pendingId,
      decision: 'confirm',
    });
    const second = await confirm(TOOLS_USER.A, {
      pendingActionId: pendingId,
      decision: 'confirm',
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.json).toEqual(first.json);
    expect(first.json).toMatchObject({
      status: 'confirmed',
      result: { outcome: 'added', summary: 'Added TINFY to your watchlist' },
    });
    const client = getToolsClient();
    const rows = await client.query(
      `SELECT count(*)::int AS n FROM watchlist
        WHERE user_id = $1 AND security_id = $2`,
      [TOOLS_USER.A, id],
    );
    expect((rows.rows[0] as { n: number }).n).toBe(1);
    const note = await client.query(
      `SELECT content::text AS content FROM messages
        WHERE user_id = $1 AND role = 'system'
        ORDER BY id DESC LIMIT 1`,
      [TOOLS_USER.A],
    );
    expect(String((note.rows[0] as { content: string }).content)).toContain(
      'Added TINFY',
    );
  });

  it('already on the watchlist confirms as already_exists [test]', async () => {
    const id = await securityId('TAAPL', 'US');
    const pendingId = await insertPending({
      userId: TOOLS_USER.A,
      conversationId: ctxFor('A').conversationId,
      actionType: 'add_to_watchlist',
      symbol: 'TAAPL',
      securityId: id,
    });
    const res = await confirm(TOOLS_USER.A, {
      pendingActionId: pendingId,
      decision: 'confirm',
    });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      status: 'confirmed',
      result: { outcome: 'already_exists' },
    });
  });

  it('opposite decision is 409 ACTION_ALREADY_DECIDED with the stored result [test]', async () => {
    const id = await securityId('TVTI', 'US');
    const pendingId = await insertPending({
      userId: TOOLS_USER.A,
      conversationId: ctxFor('A').conversationId,
      actionType: 'remove_from_watchlist',
      symbol: 'TVTI',
      securityId: id,
    });
    const first = await confirm(TOOLS_USER.A, {
      pendingActionId: pendingId,
      decision: 'confirm',
    });
    expect(first.json).toMatchObject({
      status: 'confirmed',
      result: { outcome: 'removed' },
    });
    const opposite = await confirm(TOOLS_USER.A, {
      pendingActionId: pendingId,
      decision: 'cancel',
    });
    expect(opposite.status).toBe(409);
    expect(opposite.json).toMatchObject({
      error: {
        code: 'ACTION_ALREADY_DECIDED',
        decision: 'confirmed',
        result: { outcome: 'removed' },
      },
      requestId: 'req-confirm',
    });
  });

  it('cancel then confirm is 409 and a repeat cancel is 200 [test]', async () => {
    const id = await securityId('TFLAT', 'US');
    const pendingId = await insertPending({
      userId: TOOLS_USER.A,
      conversationId: ctxFor('A').conversationId,
      actionType: 'add_to_watchlist',
      symbol: 'TFLAT',
      securityId: id,
    });
    const cancel = await confirm(TOOLS_USER.A, {
      pendingActionId: pendingId,
      decision: 'cancel',
    });
    expect(cancel.status).toBe(200);
    expect(cancel.json).toEqual({ status: 'cancelled', result: null });
    const again = await confirm(TOOLS_USER.A, {
      pendingActionId: pendingId,
      decision: 'cancel',
    });
    expect(again.json).toEqual(cancel.json);
    const opposite = await confirm(TOOLS_USER.A, {
      pendingActionId: pendingId,
      decision: 'confirm',
    });
    expect(opposite.status).toBe(409);
    expect(opposite.json).toMatchObject({
      error: {
        code: 'ACTION_ALREADY_DECIDED',
        decision: 'cancelled',
        result: null,
      },
    });
    const client = getToolsClient();
    const rows = await client.query(
      `SELECT 1 FROM watchlist WHERE user_id = $1 AND security_id = $2`,
      [TOOLS_USER.A, id],
    );
    expect(rows.rows).toHaveLength(0);
  });

  it('expired pending action is 409 ACTION_EXPIRED [test]', async () => {
    const id = await securityId('TSHOP', 'CA');
    const pendingId = await insertPending({
      userId: TOOLS_USER.A,
      conversationId: ctxFor('A').conversationId,
      actionType: 'add_to_watchlist',
      symbol: 'TSHOP',
      securityId: id,
      expiresSql: "now() - interval '1 minute'",
    });
    const res = await confirm(TOOLS_USER.A, {
      pendingActionId: pendingId,
      decision: 'confirm',
    });
    expect(res.status).toBe(409);
    expect(res.json).toMatchObject({ error: { code: 'ACTION_EXPIRED' } });
  });

  it('another user id is 404 [test]', async () => {
    const id = await securityId('BONLY', 'US');
    const pendingId = await insertPending({
      userId: TOOLS_USER.B,
      conversationId: ctxFor('B').conversationId,
      actionType: 'remove_from_watchlist',
      symbol: 'BONLY',
      securityId: id,
    });
    const res = await confirm(TOOLS_USER.A, {
      pendingActionId: pendingId,
      decision: 'confirm',
    });
    expect(res.status).toBe(404);
    expect(res.json).toMatchObject({ error: { code: 'ACTION_NOT_FOUND' } });
    const client = getToolsClient();
    const still = await client.query(
      `SELECT status FROM pending_actions WHERE id = $1::uuid`,
      [pendingId],
    );
    expect((still.rows[0] as { status: string }).status).toBe('pending');
  });

  it('remove of a missing symbol is not_found [test]', async () => {
    const id = await securityId('TNOPRICE', 'US');
    const pendingId = await insertPending({
      userId: TOOLS_USER.A,
      conversationId: ctxFor('A').conversationId,
      actionType: 'remove_from_watchlist',
      symbol: 'TNOPRICE',
      securityId: id,
    });
    const res = await confirm(TOOLS_USER.A, {
      pendingActionId: pendingId,
      decision: 'confirm',
    });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      status: 'confirmed',
      result: { outcome: 'not_found' },
    });
  });
});
