/**
 * POST /chat/confirm. Executes one pending watchlist or memory change.
 * Same decision again returns the stored body. Opposite decision is 409.
 * Another user's id is 404. Expired pending rows are 409.
 */
import { z } from 'zod';
import type { ConfirmResponse, ConfirmResult } from '../contract.js';
import type { AgentPool } from '../db.js';
import { MEMORY_MAX_PER_USER, memoryRefusal } from '../memory/policy.js';

const WatchlistPayloadSchema = z.object({
  security_id: z.number().int().positive(),
  symbol: z.string().min(1),
  note: z.string().nullable().optional(),
});

const SaveMemoryPayloadSchema = z
  .object({
    text: z.string().trim().min(1).max(200),
  })
  .strict();

const ForgetMemoryPayloadSchema = z
  .object({
    text: z.string().trim().min(1).max(200),
    memory_id: z.string().uuid(),
  })
  .strict();

export type ConfirmFailure = {
  ok: false;
  status: 400 | 404 | 409 | 500;
  code: string;
  message: string;
  decision?: 'confirmed' | 'cancelled';
  result?: ConfirmResult | null;
};

export type ConfirmSuccess = {
  ok: true;
  body: ConfirmResponse;
};

type PendingRow = {
  user_id: string;
  conversation_id: string;
  action_type: string;
  payload: unknown;
  status: string;
  result: unknown;
  expires_at: Date;
};

function confirmedBody(result: ConfirmResult): ConfirmResponse {
  return { status: 'confirmed', result };
}

function cancelledBody(): ConfirmResponse {
  return { status: 'cancelled', result: null };
}

function asResult(value: unknown): ConfirmResult | null {
  if (!value || typeof value !== 'object') return null;
  const rec = value as Record<string, unknown>;
  if (typeof rec.outcome !== 'string' || typeof rec.summary !== 'string') {
    return null;
  }
  return { outcome: rec.outcome, summary: rec.summary };
}

export async function executeConfirm(
  pool: AgentPool,
  args: {
    userId: string;
    pendingActionId: string;
    decision: 'confirm' | 'cancel';
  },
): Promise<ConfirmSuccess | ConfirmFailure> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(
      `SELECT user_id, conversation_id::text AS conversation_id, action_type,
              payload, status, result, expires_at
         FROM pending_actions
        WHERE id = $1::uuid
        FOR UPDATE`,
      [args.pendingActionId],
    );
    const row = found.rows[0] as PendingRow | undefined;
    if (!row || row.user_id !== args.userId) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        status: 404,
        code: 'ACTION_NOT_FOUND',
        message: 'Action not found',
      };
    }

    if (row.status === 'executed' || row.status === 'cancelled') {
      const original = row.status === 'executed' ? 'confirmed' : 'cancelled';
      const same =
        (original === 'confirmed' && args.decision === 'confirm') ||
        (original === 'cancelled' && args.decision === 'cancel');
      await client.query('COMMIT');
      if (same) {
        return {
          ok: true,
          body:
            original === 'confirmed'
              ? confirmedBody(
                  asResult(row.result) ?? {
                    outcome: 'added',
                    summary: 'Confirmed',
                  },
                )
              : cancelledBody(),
        };
      }
      return {
        ok: false,
        status: 409,
        code: 'ACTION_ALREADY_DECIDED',
        message:
          original === 'confirmed'
            ? 'This action was already confirmed.'
            : 'This action was already cancelled.',
        decision: original,
        result: original === 'confirmed' ? asResult(row.result) : null,
      };
    }

    const expires =
      row.expires_at instanceof Date
        ? row.expires_at
        : new Date(row.expires_at);
    if (row.status === 'expired' || expires.getTime() <= Date.now()) {
      if (row.status === 'pending') {
        await client.query(
          `UPDATE pending_actions
              SET status = 'expired'
            WHERE id = $1::uuid`,
          [args.pendingActionId],
        );
      }
      await client.query('COMMIT');
      return {
        ok: false,
        status: 409,
        code: 'ACTION_EXPIRED',
        message: 'This action has expired. Ask again.',
      };
    }

    if (args.decision === 'cancel') {
      await client.query(
        `UPDATE pending_actions
            SET status = 'cancelled', result = NULL, executed_at = now()
          WHERE id = $1::uuid`,
        [args.pendingActionId],
      );
      await appendOutcome(client, row, args.userId, 'The user cancelled this change.');
      await client.query('COMMIT');
      return { ok: true, body: cancelledBody() };
    }

    const applied = await applyConfirm(client, row, args.userId);
    if (!applied.ok) {
      await client.query('ROLLBACK');
      return applied;
    }
    await client.query(
      `UPDATE pending_actions
          SET status = 'executed', result = $2::jsonb, executed_at = now()
        WHERE id = $1::uuid`,
      [args.pendingActionId, JSON.stringify(applied.result)],
    );
    await appendOutcome(
      client,
      row,
      args.userId,
      `Confirmed: ${applied.result.summary}`,
    );
    await client.query('COMMIT');
    return { ok: true, body: confirmedBody(applied.result) };
  } catch {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    return {
      ok: false,
      status: 500,
      code: 'INTERNAL',
      message: 'Something went wrong. Please try again.',
    };
  } finally {
    client.release();
  }
}

async function applyConfirm(
  client: { query: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }> },
  row: PendingRow,
  userId: string,
): Promise<{ ok: true; result: ConfirmResult } | ConfirmFailure> {
  switch (row.action_type) {
    case 'add_to_watchlist':
      return addToWatchlist(client, row, userId);
    case 'remove_from_watchlist':
      return removeFromWatchlist(client, row, userId);
    case 'save_memory':
      return saveMemory(client, row, userId);
    case 'forget_memory':
      return forgetMemory(client, row, userId);
    default:
      return {
        ok: false,
        status: 400,
        code: 'INVALID_INPUT',
        message: 'Unknown action.',
      };
  }
}

async function addToWatchlist(
  client: { query: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }> },
  row: PendingRow,
  userId: string,
): Promise<{ ok: true; result: ConfirmResult } | ConfirmFailure> {
  const payload = WatchlistPayloadSchema.safeParse(row.payload);
  if (!payload.success) {
    return {
      ok: false,
      status: 500,
      code: 'INTERNAL',
      message: 'Something went wrong. Please try again.',
    };
  }
  const inserted = await client.query(
    `INSERT INTO watchlist (user_id, security_id, note)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, security_id) DO NOTHING
     RETURNING security_id`,
    [userId, payload.data.security_id, payload.data.note ?? null],
  );
  if (inserted.rows.length === 0) {
    return {
      ok: true,
      result: {
        outcome: 'already_exists',
        summary: `${payload.data.symbol} is already on your watchlist`,
      },
    };
  }
  return {
    ok: true,
    result: {
      outcome: 'added',
      summary: `Added ${payload.data.symbol} to your watchlist`,
    },
  };
}

async function removeFromWatchlist(
  client: { query: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }> },
  row: PendingRow,
  userId: string,
): Promise<{ ok: true; result: ConfirmResult } | ConfirmFailure> {
  const payload = WatchlistPayloadSchema.safeParse(row.payload);
  if (!payload.success) {
    return {
      ok: false,
      status: 500,
      code: 'INTERNAL',
      message: 'Something went wrong. Please try again.',
    };
  }
  const deleted = await client.query(
    `DELETE FROM watchlist
      WHERE user_id = $1
        AND security_id = $2
      RETURNING security_id`,
    [userId, payload.data.security_id],
  );
  if (deleted.rows.length === 0) {
    return {
      ok: true,
      result: {
        outcome: 'not_found',
        summary: `${payload.data.symbol} was not on your watchlist`,
      },
    };
  }
  return {
    ok: true,
    result: {
      outcome: 'removed',
      summary: `Removed ${payload.data.symbol} from your watchlist`,
    },
  };
}

async function saveMemory(
  client: { query: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }> },
  row: PendingRow,
  userId: string,
): Promise<{ ok: true; result: ConfirmResult } | ConfirmFailure> {
  const payload = SaveMemoryPayloadSchema.safeParse(row.payload);
  if (!payload.success) {
    return {
      ok: false,
      status: 500,
      code: 'INTERNAL',
      message: 'Something went wrong. Please try again.',
    };
  }
  if (memoryRefusal(payload.data.text)) {
    return {
      ok: true,
      result: {
        outcome: 'refused',
        summary: 'That memory was not saved.',
      },
    };
  }
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [userId]);
  const count = await client.query(
    `SELECT count(*)::int AS n FROM user_memories WHERE user_id = $1`,
    [userId],
  );
  const n = (count.rows[0] as { n: number } | undefined)?.n ?? 0;
  if (n >= MEMORY_MAX_PER_USER) {
    return {
      ok: true,
      result: {
        outcome: 'limit_reached',
        summary: 'You already have 30 saved memories.',
      },
    };
  }
  await client.query(
    `INSERT INTO user_memories (user_id, text) VALUES ($1, $2)`,
    [userId, payload.data.text],
  );
  return {
    ok: true,
    result: {
      outcome: 'saved',
      summary: `Saved: ${payload.data.text}`,
    },
  };
}

async function forgetMemory(
  client: { query: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }> },
  row: PendingRow,
  userId: string,
): Promise<{ ok: true; result: ConfirmResult } | ConfirmFailure> {
  const payload = ForgetMemoryPayloadSchema.safeParse(row.payload);
  if (!payload.success) {
    return {
      ok: false,
      status: 500,
      code: 'INTERNAL',
      message: 'Something went wrong. Please try again.',
    };
  }
  const deleted = await client.query(
    `DELETE FROM user_memories
      WHERE id = $1::uuid
        AND user_id = $2
      RETURNING id`,
    [payload.data.memory_id, userId],
  );
  if (deleted.rows.length === 0) {
    return {
      ok: true,
      result: {
        outcome: 'not_found',
        summary: 'That memory was already gone.',
      },
    };
  }
  return {
    ok: true,
    result: {
      outcome: 'forgotten',
      summary: `Forgot: ${payload.data.text}`,
    },
  };
}

async function appendOutcome(
  client: { query: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }> },
  row: PendingRow,
  userId: string,
  text: string,
): Promise<void> {
  await client.query(
    `INSERT INTO messages (conversation_id, user_id, role, content)
     VALUES ($1::uuid, $2, 'system', $3::jsonb)`,
    [row.conversation_id, userId, JSON.stringify([{ text }])],
  );
  await client.query(
    `UPDATE conversations
        SET updated_at = now()
      WHERE id = $1::uuid
        AND user_id = $2`,
    [row.conversation_id, userId],
  );
}
