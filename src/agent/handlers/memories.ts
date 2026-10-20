/**
 * GET /memories and DELETE /memories/{id} (page 3, M8).
 * userId comes only from the authorizer. Another user's id is 404.
 */
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { z } from 'zod';
import { getAgentPool } from '../db.js';
import { getAuthorizerUserId } from './auth.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'Content-Type,X-Amz-Date,Authorization,X-Api-Key,X-Amz-Security-Token',
  'Access-Control-Allow-Methods': 'GET,DELETE,OPTIONS',
};

function requestId(event: APIGatewayProxyEvent): string {
  return event.requestContext?.requestId ?? 'unknown';
}

function json(status: number, body: unknown): APIGatewayProxyResult {
  return {
    statusCode: status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function empty(status: number): APIGatewayProxyResult {
  return { statusCode: status, headers: CORS, body: '' };
}

function notFound(event: APIGatewayProxyEvent): APIGatewayProxyResult {
  return json(404, {
    error: { code: 'MEMORY_NOT_FOUND', message: 'Memory not found' },
    requestId: requestId(event),
  });
}

export async function handleMemories(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  if (event.httpMethod === 'OPTIONS') return empty(204);
  const userId = getAuthorizerUserId(event);
  if (!userId) {
    return json(401, {
      error: { code: 'UNAUTHORIZED', message: 'Unauthorized' },
      requestId: requestId(event),
    });
  }

  const pool = getAgentPool();
  try {
    if (event.httpMethod === 'GET' && !event.pathParameters?.id) {
      const result = await pool.query(
        `SELECT id::text AS id, text, created_at
           FROM user_memories
          WHERE user_id = $1
          ORDER BY created_at DESC`,
        [userId],
      );
      return json(200, {
        items: result.rows.map((row) => {
          const rec = row as { id: string; text: string; created_at: Date | string };
          const createdAt =
            rec.created_at instanceof Date
              ? rec.created_at.toISOString()
              : new Date(rec.created_at).toISOString();
          return { id: rec.id, text: rec.text, createdAt };
        }),
      });
    }

    if (event.httpMethod === 'DELETE') {
      const id = event.pathParameters?.id ?? '';
      if (!z.string().uuid().safeParse(id).success) {
        return json(400, {
          error: { code: 'INVALID_INPUT', message: 'Invalid memory id' },
          requestId: requestId(event),
        });
      }
      const deleted = await pool.query(
        `DELETE FROM user_memories
          WHERE id = $1::uuid
            AND user_id = $2
          RETURNING id`,
        [id, userId],
      );
      if (deleted.rows.length === 0) return notFound(event);
      return empty(204);
    }

    return json(400, {
      error: { code: 'INVALID_INPUT', message: 'Unsupported request' },
      requestId: requestId(event),
    });
  } catch {
    return json(500, {
      error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' },
      requestId: requestId(event),
    });
  }
}

export const handler = handleMemories;
