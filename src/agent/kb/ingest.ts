/**
 * Idempotent help-library ingest. Re-running replaces chunks for the same slug.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ToolDb } from '../tools/registry.js';
import { EMBEDDING_DIMS, getEmbedder, vectorLiteral, type Embedder } from './embed.js';

const CHUNK_CHARS = 2000;

export type KbChunkDraft = { slug: string; title: string; chunks: string[] };

export function parseKbMarkdown(slug: string, markdown: string): KbChunkDraft {
  const lines = markdown.replace(/^\uFEFF/, '').split('\n');
  const heading = lines.find((line) => line.startsWith('# '));
  const title = heading ? heading.slice(2).trim() : slug;
  const body = lines
    .filter((line) => !line.startsWith('# ') && !line.startsWith('> Draft'))
    .join('\n')
    .trim();
  const chunks: string[] = [];
  let current = '';
  for (const part of body.split(/\n\n+/)) {
    if ((current + '\n\n' + part).length > CHUNK_CHARS && current.length > 0) {
      chunks.push(current.trim());
      current = part;
    } else {
      current = current.length > 0 ? `${current}\n\n${part}` : part;
    }
  }
  if (current.trim().length > 0) chunks.push(current.trim());
  return { slug, title, chunks: chunks.length > 0 ? chunks : [title] };
}

export async function ingestKnowledge(
  db: ToolDb,
  dir: string,
  embed: Embedder = getEmbedder(),
): Promise<{ documents: number; chunks: number }> {
  const files = (await readdir(dir)).filter((name) => name.endsWith('.md')).sort();
  let chunks = 0;
  for (const file of files) {
    const slug = file.replace(/\.md$/, '');
    const markdown = await readFile(path.join(dir, file), 'utf8');
    const doc = parseKbMarkdown(slug, markdown);
    const existing = await db.query(
      `INSERT INTO kb_documents (slug, title)
       VALUES ($1, $2)
       ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title
       RETURNING id::text AS id`,
      [doc.slug, doc.title],
    );
    const id = (existing.rows[0] as { id: string }).id;
    await db.query(`DELETE FROM kb_chunks WHERE document_id = $1::uuid`, [id]);
    for (let index = 0; index < doc.chunks.length; index += 1) {
      const content = doc.chunks[index]!;
      const embedding = await embed(content);
      if (embedding.length !== EMBEDDING_DIMS) {
        throw new Error(`Bad embedding length for ${slug}`);
      }
      await db.query(
        `INSERT INTO kb_chunks (document_id, chunk_index, content, embedding)
         VALUES ($1::uuid, $2, $3, $4::vector)`,
        [id, index, content, vectorLiteral(embedding)],
      );
      chunks += 1;
    }
  }
  return { documents: files.length, chunks };
}
