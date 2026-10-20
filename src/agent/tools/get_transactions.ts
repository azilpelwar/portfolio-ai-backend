/**
 * get_transactions — bank transactions only (no investment-transaction table).
 * Default window: last 30 days. Amounts stay native with per-row `currency`.
 */
import { z } from 'zod';
import { TOOL_LABELS } from './labels.js';
import type { ToolContext, ToolDefinition } from './registry.js';
import { TOOL_RESULT_ROW_CAP, toolResult } from './result.js';
import { withReadOnlyTx } from './shared/readOnly.js';

const ISO_DATE = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected ISO date YYYY-MM-DD');

export const getTransactionsInput = z
  .object({
    from: ISO_DATE.optional(),
    to: ISO_DATE.optional(),
    text: z.string().optional(),
    minAmount: z.number().finite().optional(),
    maxAmount: z.number().finite().optional(),
    accountId: z.string().min(1).optional(),
    limit: z.number().int().positive().max(TOOL_RESULT_ROW_CAP).optional(),
  })
  .strict();

export type GetTransactionsInput = z.infer<typeof getTransactionsInput>;

export type TransactionRow = {
  id: string;
  accountId: string;
  date: string;
  description: string | null;
  amount: number;
  currency: string;
  transactionType: string;
  category: string | null;
};

type TxQueryRow = {
  id: string;
  account_id: string;
  transaction_date: string;
  description: string | null;
  amount: string | number;
  currency: string;
  transaction_type: string;
  category: string | null;
};

const EMPTY_MESSAGE =
  'No transactions found for this account in the selected range.';

async function resolveAsOf(
  db: ToolContext['db'],
  rows: TransactionRow[],
  to: string | undefined,
): Promise<string> {
  if (rows.length > 0) {
    return rows.reduce(
      (max, row) => (row.date > max ? row.date : max),
      rows[0]!.date,
    );
  }
  if (to !== undefined) {
    return to;
  }
  const result = await db.query(`SELECT CURRENT_DATE::text AS as_of`);
  return String((result.rows[0] as { as_of: string }).as_of);
}

export async function getTransactionsHandler(
  input: GetTransactionsInput,
  ctx: ToolContext,
): Promise<unknown> {
  return withReadOnlyTx(ctx.db, async (db) => {
    const params: unknown[] = [ctx.userId];
    let paramIndex = 2;

    let fromExpr: string;
    if (input.from !== undefined) {
      fromExpr = `$${paramIndex}::date`;
      params.push(input.from);
      paramIndex += 1;
    } else {
      fromExpr = `(CURRENT_DATE - INTERVAL '30 days')`;
    }

    let toExpr: string;
    if (input.to !== undefined) {
      toExpr = `$${paramIndex}::date`;
      params.push(input.to);
      paramIndex += 1;
    } else {
      toExpr = `CURRENT_DATE`;
    }

    let sql = `
      SELECT
        bt.id,
        bt.bank_account_id AS account_id,
        bt.transaction_date::text AS transaction_date,
        bt.description,
        bt.amount,
        ba.currency,
        bt.transaction_type,
        bt.category
      FROM bank_transactions bt
      INNER JOIN bank_accounts ba ON ba.id = bt.bank_account_id
      WHERE bt.user_id = $1
        AND bt.transaction_date >= ${fromExpr}
        AND bt.transaction_date <= ${toExpr}
    `;

    if (input.text !== undefined && input.text.length > 0) {
      sql += ` AND bt.description ILIKE $${paramIndex}`;
      params.push(`%${input.text}%`);
      paramIndex += 1;
    }
    if (input.minAmount !== undefined) {
      sql += ` AND bt.amount >= $${paramIndex}`;
      params.push(input.minAmount);
      paramIndex += 1;
    }
    if (input.maxAmount !== undefined) {
      sql += ` AND bt.amount <= $${paramIndex}`;
      params.push(input.maxAmount);
      paramIndex += 1;
    }
    if (input.accountId !== undefined) {
      sql += ` AND bt.bank_account_id = $${paramIndex}`;
      params.push(input.accountId);
      paramIndex += 1;
    }

    sql += ` ORDER BY bt.transaction_date DESC, bt.created_at DESC, bt.id DESC`;

    const fetchLimit =
      input.limit !== undefined ? input.limit : TOOL_RESULT_ROW_CAP + 1;
    sql += ` LIMIT $${paramIndex}`;
    params.push(fetchLimit);

    const result = await db.query(sql, params);
    const raw = result.rows as TxQueryRow[];

    const rows: TransactionRow[] = raw.map((r) => ({
      id: String(r.id),
      accountId: String(r.account_id),
      date: String(r.transaction_date),
      description: r.description == null ? null : String(r.description),
      amount: Number(r.amount),
      currency: String(r.currency),
      transactionType: String(r.transaction_type),
      category: r.category == null ? null : String(r.category),
    }));

    const asOf = await resolveAsOf(db, rows, input.to);
    const payload = toolResult(rows, { asOf });

    if (rows.length === 0) {
      return {
        ...payload,
        message: EMPTY_MESSAGE,
      };
    }

    return payload;
  });
}

export const getTransactionsTool: ToolDefinition<typeof getTransactionsInput> =
  {
    name: 'get_transactions',
    label: TOOL_LABELS.get_transactions,
    input: getTransactionsInput,
    handler: getTransactionsHandler,
  };
