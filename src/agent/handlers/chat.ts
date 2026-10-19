import type { APIGatewayProxyEvent, Context } from 'aws-lambda';
import type { Writable } from 'node:stream';
import { ChatRequestSchema, type ApiError, type StreamEvent } from '../contract.js';
import { delay, writeNdjsonLine } from '../ndjson.js';

const HELLO_DELTAS = [
  'Hello',
  ' from',
  ' CapitalPulse',
  ' chat',
  ' (M0).',
] as const;

export const DELTA_INTERVAL_MS = 300;

/**
 * Extract Clerk userId from the API Gateway authorizer context only.
 * Never log or echo this value.
 */
export function getAuthorizerUserId(
  event: APIGatewayProxyEvent,
): string | undefined {
  const authorizer = event.requestContext?.authorizer;
  if (!authorizer || typeof authorizer !== 'object') {
    return undefined;
  }
  const userId = authorizer['userId'];
  if (typeof userId === 'string' && userId.length > 0) {
    return userId;
  }
  return undefined;
}

function parseJsonBody(body: string | null): unknown {
  if (body == null || body === '') {
    return {};
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
}

function requestIdFrom(event: APIGatewayProxyEvent, context: Context): string {
  return event.requestContext?.requestId ?? context.awsRequestId ?? 'unknown';
}

function writeJsonError(
  stream: Writable,
  statusCode: number,
  error: ApiError,
): void {
  const httpStream = awslambda.HttpResponseStream.from(stream, {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    },
  });
  httpStream.write(JSON.stringify(error));
  httpStream.end();
}

function writeStreamEvent(stream: Writable, event: StreamEvent): void {
  writeNdjsonLine(stream, event);
}

/**
 * M0 hello-world streaming chat: 5 text_delta events 300ms apart, then done.
 * Exported for unit tests (call with a fake Writable).
 */
export async function handleChatStream(
  event: APIGatewayProxyEvent,
  responseStream: Writable,
  context: Context,
): Promise<void> {
  const requestId = requestIdFrom(event, context);

  const userId = getAuthorizerUserId(event);
  // userId is required for auth'd routes; never log or include in the body.
  if (!userId) {
    writeJsonError(responseStream, 401, {
      error: { code: 'UNAUTHORIZED', message: 'Missing authenticated user' },
      requestId,
    });
    return;
  }

  // Touch userId only to satisfy "comes from authorizer" without logging/echoing.
  void userId;

  const rawBody = parseJsonBody(event.body);
  if (rawBody === null) {
    writeJsonError(responseStream, 400, {
      error: { code: 'INVALID_INPUT', message: 'Request body must be JSON' },
      requestId,
    });
    return;
  }

  const parsed = ChatRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    writeJsonError(responseStream, 400, {
      error: {
        code: 'INVALID_INPUT',
        message: 'Invalid chat request body',
      },
      requestId,
    });
    return;
  }

  // Validated for contract compliance; M0 streams a fixed hello-world payload.
  void parsed.data;

  const httpStream = awslambda.HttpResponseStream.from(responseStream, {
    statusCode: 200,
    headers: {
      'Content-Type': 'application/x-ndjson',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache',
    },
  });

  let seq = 0;
  for (let i = 0; i < HELLO_DELTAS.length; i += 1) {
    writeStreamEvent(httpStream, {
      type: 'text_delta',
      seq: seq++,
      text: HELLO_DELTAS[i]!,
    });
    if (i < HELLO_DELTAS.length - 1) {
      await delay(DELTA_INTERVAL_MS);
    }
  }

  writeStreamEvent(httpStream, {
    type: 'done',
    seq: seq++,
    stopReason: 'end_turn',
  });

  httpStream.end();
}

export const handler = awslambda.streamifyResponse(handleChatStream);
