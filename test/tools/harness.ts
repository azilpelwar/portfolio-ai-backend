/**
 * Shared M2 tool-test harness: seed the disposable CI Postgres and assert
 * common invariants (user scoping, asOf, 50-row cap, invalid input).
 *
 * Gated like other DB tests: runs when CI=true or RUN_DB_SMOKE=1.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { z } from 'zod';
import type { DisplayCurrency } from '../../src/agent/contract';
import {
  clearTools,
  listTools,
  registerTool,
  runTool,
  type ToolContext,
  type ToolDb,
  type ToolDefinition,
} from '../../src/agent/tools/registry';
import { TOOL_RESULT_ROW_CAP } from '../../src/agent/tools/result';

export const TOOLS_USER = {
  A: 'user_tools_a',
  B: 'user_tools_b',
} as const;

export type ToolsUserKey = keyof typeof TOOLS_USER;

/** Newest fixture price / FX date in tools_seed.sql. */
export const TOOLS_AS_OF = '2026-10-15';

/** Date with a ≤5-day FX lookback gap (nearest USD→CAD is 2026-10-10). */
export const FX_GAP_LE_5_DATE = '2026-10-12';

/** Date with a >5-day FX lookback gap (nearest USD→CAD is 2026-09-20). */
export const FX_GAP_GT_5_DATE = '2026-09-28';

const SEED_PATH = path.join(__dirname, '..', 'fixtures', 'tools_seed.sql');

export const shouldRunToolsDb =
  process.env.CI === 'true' || process.env.RUN_DB_SMOKE === '1';

let sharedClient: Client | null = null;
let conversationIds: { A: string; B: string } | null = null;

function createClient(): Client {
  return new Client({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME || 'portfolio_ai',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  });
}

/** Shared pg client for tool tests (connected after seedToolsDb). */
export function getToolsClient(): Client {
  if (!sharedClient) {
    throw new Error('seedToolsDb() must be called before getToolsClient()');
  }
  return sharedClient;
}

/**
 * Connect (if needed), load `tools_seed.sql`, and cache conversation ids.
 * Idempotent: the seed deletes prior harness rows before inserting.
 */
export async function seedToolsDb(): Promise<Client> {
  if (!sharedClient) {
    sharedClient = createClient();
    await sharedClient.connect();
  }

  const sql = fs.readFileSync(SEED_PATH, 'utf8');
  await sharedClient.query(sql);

  const conv = await sharedClient.query<{ user_id: string; id: string }>(
    `SELECT user_id, id::text AS id
       FROM conversations
      WHERE user_id IN ($1, $2)`,
    [TOOLS_USER.A, TOOLS_USER.B],
  );
  const byUser = Object.fromEntries(
    conv.rows.map((r) => [r.user_id, r.id]),
  ) as Record<string, string>;
  if (!byUser[TOOLS_USER.A] || !byUser[TOOLS_USER.B]) {
    throw new Error('tools_seed.sql did not create conversations for A and B');
  }
  conversationIds = {
    A: byUser[TOOLS_USER.A],
    B: byUser[TOOLS_USER.B],
  };

  return sharedClient;
}

/** Close the shared client (call from afterAll). */
export async function closeToolsDb(): Promise<void> {
  if (sharedClient) {
    await sharedClient.end();
    sharedClient = null;
    conversationIds = null;
  }
}

function asToolDb(client: Client): ToolDb {
  return {
    query: (queryText: string, values?: unknown[]) =>
      client.query(queryText, values),
  };
}

/**
 * Lightweight context for registry/input tests that do not hit the DB.
 * Still shaped like authorizer-built context — never from model input.
 */
export function mockCtx(
  overrides: Partial<ToolContext> = {},
): ToolContext {
  return {
    userId: TOOLS_USER.A,
    conversationId: '00000000-0000-4000-8000-0000000000a1',
    displayCurrency: 'CAD',
    db: {
      query: async () => ({ rows: [] }),
    },
    ...overrides,
  };
}

/**
 * Build a ToolContext for harness user A or B.
 * Context comes from the "authorizer", never from model input.
 */
export function ctxFor(
  user: ToolsUserKey,
  displayCurrency: DisplayCurrency = 'CAD',
): ToolContext {
  const client = getToolsClient();
  if (!conversationIds) {
    throw new Error('seedToolsDb() must be called before ctxFor()');
  }
  return {
    userId: TOOLS_USER[user],
    conversationId: conversationIds[user],
    displayCurrency,
    db: asToolDb(client),
  };
}

/**
 * Assert the serialized result never contains the other user's id
 * (default: user B must not appear when querying as A).
 */
export function expectNoOtherUser(
  result: unknown,
  other: ToolsUserKey = 'B',
): void {
  const needle = TOOLS_USER[other];
  const blob = JSON.stringify(result);
  expect(blob).not.toContain(needle);
}

/** Assert `asOf` is present and an ISO calendar date. */
export function expectAsOf(result: unknown): void {
  expect(result).toEqual(
    expect.objectContaining({
      asOf: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    }),
  );
}

/**
 * Assert the 50-row cap: at most 50 rows; if truncated, `truncated: true`.
 */
export function expectRowCap(result: unknown): void {
  expect(result).toEqual(expect.objectContaining({ rows: expect.any(Array) }));
  const payload = result as { rows: unknown[]; truncated?: boolean };
  expect(payload.rows.length).toBeLessThanOrEqual(TOOL_RESULT_ROW_CAP);
  if (payload.truncated) {
    expect(payload.truncated).toBe(true);
    expect(payload.rows.length).toBe(TOOL_RESULT_ROW_CAP);
  }
}

/**
 * Assert that running `tool` with `badInput` yields INVALID_INPUT and does
 * not throw. Registers the tool if it is not already registered.
 */
export async function expectInvalidInput(
  tool: {
    name: string;
    label: string;
    input: z.ZodTypeAny;
    handler: (input: never, ctx: ToolContext) => Promise<unknown>;
  },
  badInput: unknown,
): Promise<void> {
  // Keep existing registry tools; only register if missing.
  if (!listTools().some((t) => t.name === tool.name)) {
    registerTool(tool as ToolDefinition);
  }

  // Validation runs before the handler, so a mock ctx is enough.
  const result = await runTool(tool.name, badInput, mockCtx());
  expect(result).toEqual({
    error: {
      code: 'INVALID_INPUT',
      message: expect.any(String),
    },
  });
  expect(
    (result as { error: { message: string } }).error.message.length,
  ).toBeGreaterThan(0);

  // Avoid polluting other tests when the caller only needed a one-shot check
  // and registered a disposable tool name starting with "__".
  if (tool.name.startsWith('__')) {
    clearTools();
  }
}

/** Zod schema for a disposable dummy tool used by registry unit tests. */
export const dummyToolInput = z
  .object({
    q: z.string().optional(),
  })
  .strict();

export type DummyToolInput = z.infer<typeof dummyToolInput>;

export function makeDummyTool<I extends z.ZodTypeAny = typeof dummyToolInput>(
  overrides: {
    name?: string;
    label?: string;
    input?: I;
    handler?: (input: z.infer<I>, ctx: ToolContext) => Promise<unknown>;
  } = {},
): ToolDefinition<I> {
  const input = (overrides.input ?? dummyToolInput) as I;
  const handler =
    overrides.handler ??
    (async (parsed: z.infer<I>) => {
      const q =
        parsed && typeof parsed === 'object' && 'q' in parsed
          ? (parsed as DummyToolInput).q
          : null;
      return {
        rows: [{ ok: true, q: q ?? null }],
        asOf: TOOLS_AS_OF,
      };
    });

  return {
    name: overrides.name ?? '__dummy_tool',
    label: overrides.label ?? 'Dummy tool',
    input,
    handler,
  };
}
