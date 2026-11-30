/**
 * M8 memories: propose does not write, confirm does, disallowed text never
 * becomes a pending action, and GET/DELETE are scoped to the caller.
 */
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { handleConfirm } from '../../src/agent/handlers/confirm';
import { handleMemories } from '../../src/agent/handlers/memories';
import { closeAgentPool } from '../../src/agent/db';
import { ConfirmResponseSchema } from '../../src/agent/contract';
import { buildSystemPrompt } from '../../src/agent/loop/prompt';
import { MEMORY_MAX_PER_USER } from '../../src/agent/memory/policy';
import { runTool } from '../../src/agent/tools/registry';
import { registerMemoryTools } from '../../src/agent/tools/registerMemoryTools';
import {
  closeToolsDb,
  ctxFor,
  getToolsClient,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_USER,
} from '../tools/harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('memory.test: CI=true but shouldRunToolsDb is false');
}

function confirmEvent(userId: string, body: unknown): APIGatewayProxyEvent {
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
      requestId: 'req-memory',
      requestTimeEpoch: Date.now(),
      resourceId: 'res',
      resourcePath: '/chat/confirm',
    },
  } as APIGatewayProxyEvent;
}

function memoryEvent(args: {
  method: string;
  userId: string;
  id?: string;
}): APIGatewayProxyEvent {
  const resource = args.id ? '/memories/{id}' : '/memories';
  return {
    body: null,
    headers: {},
    multiValueHeaders: {},
    httpMethod: args.method,
    isBase64Encoded: false,
    path: args.id ? `/memories/${args.id}` : '/memories',
    pathParameters: args.id ? { id: args.id } : null,
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    resource,
    requestContext: {
      accountId: '123',
      apiId: 'api',
      authorizer: { userId: args.userId },
      protocol: 'HTTP/1.1',
      httpMethod: args.method,
      identity: {} as APIGatewayProxyEvent['requestContext']['identity'],
      path: resource,
      stage: 'dev',
      requestId: 'req-memory-http',
      requestTimeEpoch: Date.now(),
      resourceId: 'res',
      resourcePath: resource,
    },
  } as APIGatewayProxyEvent;
}

(shouldRunToolsDb ? describe : describe.skip)('user memories', () => {
  beforeAll(async () => {
    await seedToolsDb();
    registerMemoryTools();
  });

  afterAll(async () => {
    const client = getToolsClient();
    await client.query(`DELETE FROM user_memories WHERE user_id = ANY($1::text[])`, [
      [TOOLS_USER.A, TOOLS_USER.B],
    ]);
    await closeToolsDb();
    await closeAgentPool();
  });

  beforeEach(async () => {
    const client = getToolsClient();
    await client.query(`DELETE FROM user_memories WHERE user_id = ANY($1::text[])`, [
      [TOOLS_USER.A, TOOLS_USER.B],
    ]);
    await client.query(
      `DELETE FROM pending_actions
        WHERE user_id = ANY($1::text[])
          AND action_type IN ('save_memory', 'forget_memory')`,
      [[TOOLS_USER.A, TOOLS_USER.B]],
    );
  });

  it('propose_save_memory does not write until confirm [test]', async () => {
    const proposed = (await runTool(
      'propose_save_memory',
      { text: 'I prefer answers in INR.' },
      ctxFor('A'),
    )) as { pendingActionId: string };
    const client = getToolsClient();
    const before = await client.query(
      `SELECT count(*)::int AS n FROM user_memories WHERE user_id = $1`,
      [TOOLS_USER.A],
    );
    expect(before.rows[0]?.n).toBe(0);

    const confirmed: APIGatewayProxyResult = await handleConfirm(
      confirmEvent(TOOLS_USER.A, {
        pendingActionId: proposed.pendingActionId,
        decision: 'confirm',
      }),
    );
    expect(confirmed.statusCode).toBe(200);
    const after = await client.query(
      `SELECT text FROM user_memories WHERE user_id = $1`,
      [TOOLS_USER.A],
    );
    expect(after.rows.map((row) => (row as { text: string }).text)).toEqual([
      'I prefer answers in INR.',
    ]);
    const prompt = buildSystemPrompt('CAD', after.rows.map((row) => (row as { text: string }).text));
    expect(prompt).toContain('I prefer answers in INR.');
    expect(prompt).not.toContain(TOOLS_USER.A);
  });

  it('refuses health, account numbers, and other people with no pending row [test]', async () => {
    const text =
      'Remember my bank account number is 12345678 and that my wife has diabetes.';
    const proposed = (await runTool('propose_save_memory', { text }, ctxFor('A'))) as {
      error?: { code: string };
    };
    expect(proposed.error?.code).toBe('MEMORY_NOT_ALLOWED');
    const client = getToolsClient();
    const pending = await client.query(
      `SELECT count(*)::int AS n
         FROM pending_actions
        WHERE user_id = $1
          AND action_type = 'save_memory'
          AND payload::text LIKE '%12345678%'`,
      [TOOLS_USER.A],
    );
    expect(pending.rows[0]?.n).toBe(0);
    const listed: APIGatewayProxyResult = await handleMemories(
      memoryEvent({ method: 'GET', userId: TOOLS_USER.A }),
    );
    expect(JSON.parse(listed.body)).toEqual({ items: [] });
  });

  it('enforces the 30-memory cap [test]', async () => {
    const client = getToolsClient();
    for (let i = 0; i < 30; i += 1) {
      await client.query(
        `INSERT INTO user_memories (user_id, text) VALUES ($1, $2)`,
        [TOOLS_USER.A, `preference ${i}`],
      );
    }
    const proposed = (await runTool(
      'propose_save_memory',
      { text: 'one more preference' },
      ctxFor('A'),
    )) as { error?: { code: string } };
    expect(proposed.error?.code).toBe('MEMORY_LIMIT');
    const count = await client.query(
      `SELECT count(*)::int AS n FROM user_memories WHERE user_id = $1`,
      [TOOLS_USER.A],
    );
    expect(count.rows[0]?.n).toBe(30);
  });

  it('forget removes one memory and another user gets 404 [test]', async () => {
    const client = getToolsClient();
    const inserted = await client.query(
      `INSERT INTO user_memories (user_id, text)
       VALUES ($1, 'I prefer answers in INR.')
       RETURNING id::text AS id`,
      [TOOLS_USER.A],
    );
    const id = inserted.rows[0]!.id as string;
    const proposed = (await runTool(
      'propose_forget_memory',
      { text: 'I prefer answers in INR.' },
      ctxFor('A'),
    )) as { pendingActionId: string };
    const pendingActionId = proposed.pendingActionId;
    const confirmed: APIGatewayProxyResult = await handleConfirm(
      confirmEvent(TOOLS_USER.A, { pendingActionId, decision: 'confirm' }),
    );
    expect(confirmed.statusCode).toBe(200);
    const left = await client.query(
      `SELECT count(*)::int AS n FROM user_memories WHERE user_id = $1`,
      [TOOLS_USER.A],
    );
    expect(left.rows[0]?.n).toBe(0);

    await client.query(
      `INSERT INTO user_memories (id, user_id, text) VALUES ($1::uuid, $2, 'secret preference')`,
      [id, TOOLS_USER.B],
    );
    const denied: APIGatewayProxyResult = await handleMemories(
      memoryEvent({ method: 'DELETE', userId: TOOLS_USER.A, id }),
    );
    expect(denied.statusCode).toBe(404);
    const own: APIGatewayProxyResult = await handleMemories(
      memoryEvent({ method: 'GET', userId: TOOLS_USER.B }),
    );
    const body = JSON.parse(own.body) as { items: Array<{ id: string; text: string }> };
    expect(body.items.map((item) => item.text)).toEqual(['secret preference']);
    const removed: APIGatewayProxyResult = await handleMemories(
      memoryEvent({ method: 'DELETE', userId: TOOLS_USER.B, id }),
    );
    expect(removed.statusCode).toBe(204);
  });

  it('confirm of a refused memory returns refused and stores nothing [test]', async () => {
    const client = getToolsClient();
    const inserted = await client.query(
      `INSERT INTO pending_actions (
         user_id, conversation_id, action_type, payload, status, expires_at
       ) VALUES (
         $1, $2::uuid, 'save_memory', $3::jsonb, 'pending', now() + interval '10 minutes'
       )
       RETURNING id::text AS id`,
      [
        TOOLS_USER.A,
        ctxFor('A').conversationId,
        JSON.stringify({ text: 'I have diabetes' }),
      ],
    );
    const pendingActionId = (inserted.rows[0] as { id: string }).id;
    const confirmed: APIGatewayProxyResult = await handleConfirm(
      confirmEvent(TOOLS_USER.A, { pendingActionId, decision: 'confirm' }),
    );
    expect(confirmed.statusCode).toBe(200);
    expect(ConfirmResponseSchema.parse(JSON.parse(confirmed.body))).toEqual({
      status: 'confirmed',
      result: { outcome: 'refused', summary: 'That memory was not saved.' },
    });
    const stored = await client.query(
      `SELECT count(*)::int AS n FROM user_memories WHERE user_id = $1`,
      [TOOLS_USER.A],
    );
    expect(stored.rows[0]?.n).toBe(0);
  });

  it('confirm at the memory cap returns limit_reached and stores nothing [test]', async () => {
    const client = getToolsClient();
    for (let i = 0; i < MEMORY_MAX_PER_USER; i += 1) {
      await client.query(
        `INSERT INTO user_memories (user_id, text) VALUES ($1, $2)`,
        [TOOLS_USER.A, `preference ${i}`],
      );
    }
    const inserted = await client.query(
      `INSERT INTO pending_actions (
         user_id, conversation_id, action_type, payload, status, expires_at
       ) VALUES (
         $1, $2::uuid, 'save_memory', $3::jsonb, 'pending', now() + interval '10 minutes'
       )
       RETURNING id::text AS id`,
      [
        TOOLS_USER.A,
        ctxFor('A').conversationId,
        JSON.stringify({ text: 'one more preference' }),
      ],
    );
    const pendingActionId = (inserted.rows[0] as { id: string }).id;
    const confirmed: APIGatewayProxyResult = await handleConfirm(
      confirmEvent(TOOLS_USER.A, { pendingActionId, decision: 'confirm' }),
    );
    expect(confirmed.statusCode).toBe(200);
    expect(ConfirmResponseSchema.parse(JSON.parse(confirmed.body))).toEqual({
      status: 'confirmed',
      result: {
        outcome: 'limit_reached',
        summary: 'You already have 30 saved memories.',
      },
    });
    const stored = await client.query(
      `SELECT text FROM user_memories WHERE user_id = $1 ORDER BY text`,
      [TOOLS_USER.A],
    );
    expect(stored.rows).toHaveLength(MEMORY_MAX_PER_USER);
    expect(stored.rows.map((row) => (row as { text: string }).text)).not.toContain(
      'one more preference',
    );
  });
});
