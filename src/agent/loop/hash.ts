import { createHash } from 'node:crypto';

/** sha256 hex of the authorizer user id. Safe to log. Never log the raw id. */
export function hashUserId(userId: string): string {
  return createHash('sha256').update(userId).digest('hex');
}
