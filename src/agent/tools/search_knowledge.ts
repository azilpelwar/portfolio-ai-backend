/**
 * search_knowledge — cosine top 5 chunks from the help library.
 */
import { z } from 'zod';
import { getEmbedder, vectorLiteral } from '../kb/embed.js';
import { TOOL_LABELS } from './labels.js';
import type { ToolContext, ToolDefinition } from './registry.js';
import { withReadOnlyTx } from './shared/readOnly.js';

export const searchKnowledgeInput = z
  .object({
    query: z.string().trim().min(1).max(500),
  })
  .strict();

export const searchKnowledgeTool: ToolDefinition<typeof searchKnowledgeInput> = {
  name: 'search_knowledge',
  label: TOOL_LABELS.search_knowledge,
  input: searchKnowledgeInput,
  handler: async (input, ctx: ToolContext) => {
    const embedding = await getEmbedder()(input.query);
    return withReadOnlyTx(ctx.db, async (db) => {
      const result = await db.query(
        `SELECT d.title, c.content
           FROM kb_chunks c
           JOIN kb_documents d ON d.id = c.document_id
          WHERE c.embedding IS NOT NULL
          ORDER BY c.embedding <=> $1::vector
          LIMIT 5`,
        [vectorLiteral(embedding)],
      );
      const chunks = (result.rows as Array<{ title: string; content: string }>).map(
        (row) => ({ title: row.title, content: row.content }),
      );
      return chunks.length === 0
        ? { chunks, message: 'The help library has no matching article.' }
        : { chunks };
    });
  },
};
