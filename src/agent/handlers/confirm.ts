/**
 * POST /chat/confirm — same Clerk authorizer as POST /chat. Not streamed.
 */
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import {
  ConfirmRequestSchema,
  type ApiError,
} from '../contract.js';
import { executeConfirm } from '../confirm/execute.js';
import { getAgentPool } from '../db.js';
import { getAuthorizerUserId } from './auth.js';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'Content-Type,X-Amz-Date,Authorization,X-Api-Key,X-Amz-Security-Token',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
};

function requestIdFrom(event: APIGatewayProxyEvent): string {
  return event.requestContext?.requestId ?? 'unknown';
}

function json(statusCode: number, body: unknown): APIGatewayProxyResult {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(body),
  };
}

function errorBody(
  requestId: string,
  code: string,
  message: string,
  extra?: { decision?: 'confirmed' | 'cancelled'; result?: ApiError['error']['result'] },
): ApiError {
  return {
    error: {
      code,
      message,
      ...(extra?.decision ? { decision: extra.decision } : {}),
      ...(extra && 'result' in extra ? { result: extra.result ?? null } : {}),
    },
    requestId,
  };
}

function parseBody(event: APIGatewayProxyEvent): unknown {
  if (event.body == null || event.body === '') return {};
  try {
    return JSON.parse(event.body) as unknown;
  } catch {
    return null;
  }
}

export async function handleConfirm(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  const requestId = requestIdFrom(event);
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  const userId = getAuthorizerUserId(event);
  if (!userId) {
    return json(
      401,
      errorBody(requestId, 'UNAUTHORIZED', 'Missing authenticated user'),
    );
  }

  const raw = parseBody(event);
  if (raw === null) {
    return json(
      400,
      errorBody(requestId, 'INVALID_INPUT', 'Request body must be JSON'),
    );
  }
  const parsed = ConfirmRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      400,
      errorBody(requestId, 'INVALID_INPUT', 'Invalid confirm request body'),
    );
  }

  const outcome = await executeConfirm(getAgentPool(), {
    userId,
    pendingActionId: parsed.data.pendingActionId,
    decision: parsed.data.decision,
  });
  if (!outcome.ok) {
    return json(
      outcome.status,
      errorBody(requestId, outcome.code, outcome.message, {
        ...(outcome.decision ? { decision: outcome.decision } : {}),
        ...(outcome.decision ? { result: outcome.result ?? null } : {}),
      }),
    );
  }
  return json(200, outcome.body);
}

export const handler = handleConfirm;
