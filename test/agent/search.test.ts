/**
 * Hybrid search and knowledge ingest against Postgres with pgvector.
 * CI's image is pgvector/pgvector:pg16. A Postgres without the vector type
 * cannot apply migration 005.
 */
import path from 'node:path';
import { deterministicEmbedding, setEmbedderForTests } from '../../src/agent/kb/embed';
import { ingestKnowledge } from '../../src/agent/kb/ingest';
import { runTool } from '../../src/agent/tools/registry';
import { registerSearchTools } from '../../src/agent/tools/registerSearchTools';
import {
  closeToolsDb,
  ctxFor,
  getToolsClient,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_USER,
} from '../tools/harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('search.test: CI=true but shouldRunToolsDb is false');
}

(shouldRunToolsDb ? describe : describe.skip)('M7 search', () => {
  beforeAll(async () => {
    await seedToolsDb();
    const client = getToolsClient();
    const ready = await client.query(
      `SELECT to_regtype('vector') IS NOT NULL AS ok`,
    );
    if (ready.rows[0]?.ok !== true) {
      throw new Error(
        'pgvector is not installed. CI uses pgvector/pgvector:pg16 and migration 005.',
      );
    }
    setEmbedderForTests(async (text) => deterministicEmbedding(text));
    registerSearchTools();
    await ingestKnowledge(client, path.join(__dirname, '../../kb'), async (text) =>
      deterministicEmbedding(text),
    );
    await client.query(
      `UPDATE bank_transactions
          SET description_embedding = $2::vector
        WHERE user_id = $1
          AND description IN ('STARBUCKS #1234', 'TIM HORTONS #0567')`,
      [
        TOOLS_USER.A,
        `[${deterministicEmbedding('STARBUCKS #1234').join(',')}]`,
      ],
    );
    await client.query(
      `UPDATE bank_transactions
          SET description_embedding = $2::vector
        WHERE user_id = $1 AND description = 'TIM HORTONS #0567'`,
      [TOOLS_USER.A, `[${deterministicEmbedding('TIM HORTONS #0567').join(',')}]`],
    );
  });

  afterAll(async () => {
    setEmbedderForTests(null);
    await closeToolsDb();
  });

  it('search_knowledge returns the FHSA title and no contribution amount', async () => {
    const result = (await runTool(
      'search_knowledge',
      { query: 'What is an FHSA?' },
      ctxFor('A'),
    )) as { chunks: Array<{ title: string; content: string }> };
    expect(result.chunks.some((chunk) => chunk.title === 'FHSA')).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/\$\d/);
  });

  it('coffee search finds the merchant rows that do not say coffee', async () => {
    const fts = await getToolsClient().query(
      `SELECT id FROM bank_transactions
        WHERE user_id = $1
          AND description_tsv @@ plainto_tsquery('simple', 'coffee')`,
      [TOOLS_USER.A],
    );
    expect(fts.rows).toHaveLength(0);
    const result = (await runTool(
      'search_transactions',
      { query: 'coffee' },
      ctxFor('A'),
    )) as { rows: Array<{ description: string }> };
    const descriptions = result.rows.map((row) => row.description).sort();
    expect(descriptions).toEqual(['STARBUCKS #1234', 'TIM HORTONS #0567']);
  });

  it('ingest is idempotent', async () => {
    const client = getToolsClient();
    const once = await ingestKnowledge(client, path.join(__dirname, '../../kb'), async (text) =>
      deterministicEmbedding(text),
    );
    const twice = await ingestKnowledge(client, path.join(__dirname, '../../kb'), async (text) =>
      deterministicEmbedding(text),
    );
    expect(twice).toEqual(once);
    const count = await client.query(`SELECT count(*)::int AS n FROM kb_chunks`);
    expect(count.rows[0]?.n).toBe(once.chunks);
  });
});
