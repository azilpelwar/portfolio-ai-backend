/**
 * Load kb/*.md into kb_documents / kb_chunks. Safe to re-run.
 * Uses Bedrock Titan unless EMBED_FAKE=1.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeAgentPool, getAgentPool } from '../src/agent/db.ts';
import { deterministicEmbedding, setEmbedderForTests } from '../src/agent/kb/embed.ts';
import { ingestKnowledge } from '../src/agent/kb/ingest.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (process.env.EMBED_FAKE === '1') {
  setEmbedderForTests(async (text) => deterministicEmbedding(text));
}

const result = await ingestKnowledge(getAgentPool(), path.join(root, 'kb'));
console.log(JSON.stringify(result));
await closeAgentPool();
