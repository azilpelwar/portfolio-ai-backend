import type { ToolDb } from '../tools/registry.js';
import { MEMORY_MAX_PER_USER } from './policy.js';

/** Newest first. Text only — never the user id. */
export async function loadUserMemories(
  db: ToolDb,
  userId: string,
): Promise<string[]> {
  const result = await db.query(
    `SELECT text
       FROM user_memories
      WHERE user_id = $1
      ORDER BY created_at DESC
      LIMIT $2`,
    [userId, MEMORY_MAX_PER_USER],
  );
  return result.rows.map((row) => (row as { text: string }).text);
}
