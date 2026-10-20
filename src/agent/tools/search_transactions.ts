/**
 * search_transactions — tsvector + pgvector, reciprocal rank fusion, top 20.
 * Scoped to the authorizer user. Descriptions are untrusted data.
 */
import { z } from 'zod';
import { getEmbedder, vectorLiteral } from '../kb/embed.js';
import { TOOL_LABELS } from './labels.js';
import type { ToolContext, ToolDefinition } from './registry.js';
import { withReadOnlyTx } from './shared/readOnly.js';

const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const searchTransactionsInput = z
  .object({
    query: z.string().trim().min(1).max(500),
    from: ISO_DATE.optional(),
    to: ISO_DATE.optional(),
  })
  .strict();

export const searchTransactionsTool: ToolDefinition<typeof searchTransactionsInput> = {
  name: 'search_transactions',
  label: TOOL_LABELS.search_transactions,
  input: searchTransactionsInput,
  handler: async (input, ctx: ToolContext) => {
    const embedding = await getEmbedder()(input.query);
    return withReadOnlyTx(ctx.db, async (db) => {
      const result = await db.query(
        `WITH fts AS (
           SELECT id,
                  row_number() OVER (
                    ORDER BY ts_rank(description_tsv, plainto_tsquery('simple', $2)) DESC, id
                  ) AS rnk
             FROM bank_transactions
            WHERE user_id = $1
              AND description_tsv @@ plainto_tsquery('simple', $2)
              AND ($4::date IS NULL OR transaction_date >= $4::date)
              AND ($5::date IS NULL OR transaction_date <= $5::date)
            LIMIT 20
         ),
         vec AS (
           SELECT id,
                  row_number() OVER (ORDER BY description_embedding <=> $3::vector, id) AS rnk
             FROM bank_transactions
            WHERE user_id = $1
              AND description_embedding IS NOT NULL
              AND ($4::date IS NULL OR transaction_date >= $4::date)
              AND ($5::date IS NULL OR transaction_date <= $5::date)
            ORDER BY description_embedding <=> $3::vector
            LIMIT 20
         ),
         fused AS (
           SELECT COALESCE(fts.id, vec.id) AS id,
                  COALESCE(1.0 / (60 + fts.rnk), 0) + COALESCE(1.0 / (60 + vec.rnk), 0) AS score
             FROM fts
             FULL OUTER JOIN vec ON vec.id = fts.id
         )
         SELECT bt.id, bt.transaction_date::text AS date, bt.description, bt.amount::float AS amount
           FROM fused
           JOIN bank_transactions bt ON bt.id = fused.id AND bt.user_id = $1
          ORDER BY fused.score DESC, bt.id
          LIMIT 20`,
        [
          ctx.userId,
          input.query,
          vectorLiteral(embedding),
          input.from ?? null,
          input.to ?? null,
        ],
      );
      return result.rows.length === 0
        ? { rows: result.rows, message: 'No transactions matched that search.' }
        : { rows: result.rows };
    });
  },
};
