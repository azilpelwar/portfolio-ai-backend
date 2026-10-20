/**
 * Shared M2 tool-test harness: seed the disposable CI Postgres and assert
 * common invariants (user scoping, asOf, 50-row cap, invalid input).
 *
 * ## Isolation contract
 *
 * - Cleanup deletes **only** harness-owned rows (`user_tools_a` /
 *   `user_tools_b`, T*-prefixed / `BONLY` securities, `source='tools_seed'`
 *   FX). It never touches real tickers other suites rely on.
 * - **Read-only tool tests** (get_* / render_chart): call `seedToolsDb()` once
 *   per file in `beforeAll`, and `closeToolsDb()` in `afterAll` (which runs
 *   cleanup). Do not leave harness rows for later suites.
 * - **Tests that write** (`propose_*` → `pending_actions`): either reseed in
 *   `beforeEach` via `seedToolsDb()`, or run inside a transaction that is
 *   rolled back. Do not rely on shared mutable state across files.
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

/**
 * B-only seed markers. A tool result for user A must never contain any of
 * these substrings (holdings/txns/watchlist often omit `user_id`).
 */
export const TOOLS_USER_B_MARKERS = [
  'user_tools_b',
  'BONLY',
  'Beta Only Corp',
  'Harness txn B',
  'bt_tools_b_',
  'ba_tools_b',
  'Harness Bank B',
  'B Portfolio',
  'B watches',
] as const;

/**
 * A-only seed markers for the reverse check `expectNoOtherUser(result, 'A')`.
 */
export const TOOLS_USER_A_MARKERS = [
  'user_tools_a',
  'TAAPL',
  'TSHOP',
  'TINFY',
  'TVTI',
  'TINEUNC',
  'TFLAT',
  'TNOPRICE',
  'TORPHAN',
  'Tools Apple Stand-in',
  'Tools Shop Inc.',
  'Tools Infy Stand-in',
  'Tools Vanguard ETF',
  'Unclassified India Co',
  'Flat Gain Corp',
  'No Price Yet Inc',
  'Orphan Symbol Co',
  'Harness txn A',
  'bt_tools_a_',
  'ba_tools_a',
  'Harness Bank A',
  'A Portfolio',
  'A watches',
] as const;

/** Harness security symbols (for cleanup / seed sync assertions). */
export const TOOLS_HARNESS_SYMBOLS = [
  'TAAPL',
  'TSHOP',
  'TINFY',
  'TVTI',
  'TINEUNC',
  'TFLAT',
  'TNOPRICE',
  'BONLY',
] as const;

const FIXTURES_DIR = path.join(__dirname, '..', 'fixtures');
const SEED_PATH = path.join(FIXTURES_DIR, 'tools_seed.sql');
const CLEANUP_PATH = path.join(FIXTURES_DIR, 'tools_cleanup.sql');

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
 * Delete harness-owned rows only (see `tools_cleanup.sql`).
 * Safe to call when no client is open (connects briefly) or on the shared client.
 */
export async function cleanupToolsDb(): Promise<void> {
  const sql = fs.readFileSync(CLEANUP_PATH, 'utf8');
  if (sharedClient) {
    await sharedClient.query(sql);
    conversationIds = null;
    return;
  }

  const client = createClient();
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/**
 * Connect (if needed), clean prior harness rows, load `tools_seed.sql`, and
 * cache conversation ids. Idempotent.
 */
export async function seedToolsDb(): Promise<Client> {
  if (!sharedClient) {
    sharedClient = createClient();
    await sharedClient.connect();
  }

  await cleanupToolsDb();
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

/**
 * Clean harness rows, then close the shared client (call from afterAll).
 */
export async function closeToolsDb(): Promise<void> {
  if (sharedClient) {
    try {
      await cleanupToolsDb();
    } finally {
      await sharedClient.end();
      sharedClient = null;
      conversationIds = null;
    }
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
export function mockCtx(overrides: Partial<ToolContext> = {}): ToolContext {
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

function markersFor(other: ToolsUserKey): readonly string[] {
  return other === 'B' ? TOOLS_USER_B_MARKERS : TOOLS_USER_A_MARKERS;
}

/**
 * Assert the serialized result never contains any seed marker for `other`
 * (default B). Catches cross-user leaks even when rows omit `user_id`.
 */
export function expectNoOtherUser(
  result: unknown,
  other: ToolsUserKey = 'B',
): void {
  const blob = JSON.stringify(result);
  const markers = markersFor(other);
  const hits = markers.filter((m) => blob.includes(m));
  expect(hits).toEqual([]);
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
  if (!listTools().some((t) => t.name === tool.name)) {
    registerTool(tool as ToolDefinition);
  }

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
