import { Writable } from 'node:stream';
import type { APIGatewayProxyEvent, Context } from 'aws-lambda';
import { installFakeAwsLambda } from './awslambda-mock';

type StreamEvent = {
  type: string;
  seq: number;
  text?: string;
  stopReason?: string;
};

function createFakeResponseStream(): {
  stream: Writable;
  getOutput: () => string;
} {
  const chunks: Buffer[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      callback();
    },
  });
  return {
    stream,
    getOutput: () => Buffer.concat(chunks).toString('utf8'),
  };
}

function makeEvent(
  overrides: Partial<APIGatewayProxyEvent> & {
    authorizer?: Record<string, string>;
    bodyObj?: unknown;
  } = {},
): APIGatewayProxyEvent {
  const { authorizer, bodyObj, ...rest } = overrides;
  const body =
    rest.body !== undefined
      ? rest.body
      : JSON.stringify(
          bodyObj ?? { message: 'hello from the client' },
        );

  return {
    body,
    headers: {},
    multiValueHeaders: {},
    httpMethod: 'POST',
    isBase64Encoded: false,
    path: '/chat',
    pathParameters: null,
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    resource: '/chat',
    requestContext: {
      accountId: '123',
      apiId: 'api',
      authorizer: authorizer ?? { userId: 'user_test_123' },
      protocol: 'HTTP/1.1',
      httpMethod: 'POST',
      identity: {
        accessKey: null,
        accountId: null,
        apiKey: null,
        apiKeyId: null,
        caller: null,
        clientCert: null,
        cognitoAuthenticationProvider: null,
        cognitoAuthenticationType: null,
        cognitoIdentityId: null,
        cognitoIdentityPoolId: null,
        principalOrgId: null,
        sourceIp: '127.0.0.1',
        user: null,
        userAgent: 'jest',
        userArn: null,
      },
      path: '/chat',
      stage: 'dev',
      requestId: 'req-test-1',
      requestTimeEpoch: Date.now(),
      resourceId: 'res',
      resourcePath: '/chat',
    },
    ...rest,
  } as APIGatewayProxyEvent;
}

function makeContext(): Context {
  return {
    awsRequestId: 'aws-req-1',
    callbackWaitsForEmptyEventLoop: true,
    functionName: 'chat',
    functionVersion: '$LATEST',
    invokedFunctionArn: 'arn:aws:lambda:us-east-1:123:function:chat',
    memoryLimitInMB: '512',
    logGroupName: '/aws/lambda/chat',
    logStreamName: 'stream',
    getRemainingTimeInMillis: () => 30_000,
    done: () => undefined,
    fail: () => undefined,
    succeed: () => undefined,
  };
}

function parseNdjson(output: string): StreamEvent[] {
  return output
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as StreamEvent);
}

describe('handleChatStream (M0 hello-world)', () => {
  let getLastMeta: () =>
    | { statusCode: number; headers?: Record<string, string>; chunks: Buffer[] }
    | undefined;
  let handleChatStream: typeof import('../../src/agent/handlers/chat').handleChatStream;
  let DELTA_INTERVAL_MS: typeof import('../../src/agent/handlers/chat').DELTA_INTERVAL_MS;

  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers();
    const fake = installFakeAwsLambda();
    getLastMeta = fake.getLastMeta;
    // require() after resetModules so the fake awslambda global is in place
    const mod = require('../../src/agent/handlers/chat') as typeof import('../../src/agent/handlers/chat');
    handleChatStream = mod.handleChatStream;
    DELTA_INTERVAL_MS = mod.DELTA_INTERVAL_MS;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('streams 5 text_delta events 300ms apart then done with increasing seq', async () => {
    const { stream, getOutput } = createFakeResponseStream();
    const event = makeEvent();
    const context = makeContext();

    const done = handleChatStream(event, stream, context);

    // First delta is written immediately
    await Promise.resolve();
    let events = parseNdjson(getOutput());
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'text_delta', seq: 0 });

    // Four 300ms gaps between five deltas; check progressive delivery
    for (let i = 1; i < 4; i += 1) {
      await jest.advanceTimersByTimeAsync(DELTA_INTERVAL_MS);
      events = parseNdjson(getOutput());
      expect(events).toHaveLength(i + 1);
      expect(events[i]).toMatchObject({ type: 'text_delta', seq: i });
    }

    // Final interval delivers the 5th text_delta; done follows immediately (no extra wait)
    await jest.advanceTimersByTimeAsync(DELTA_INTERVAL_MS);
    await done;
    events = parseNdjson(getOutput());
    expect(events).toHaveLength(6);
    expect(events[4]).toMatchObject({ type: 'text_delta', seq: 4 });
    expect(events[5]).toEqual({
      type: 'done',
      seq: 5,
      stopReason: 'end_turn',
    });

    const seqs = events.map((e) => e.seq);
    expect(seqs).toEqual([0, 1, 2, 3, 4, 5]);

    const meta = getLastMeta();
    expect(meta?.statusCode).toBe(200);
    expect(meta?.headers?.['Content-Type']).toBe('application/x-ndjson');

    // userId must never appear in the streamed body
    expect(getOutput()).not.toContain('user_test_123');
  });

  it('returns 401 JSON when authorizer userId is missing', async () => {
    const { stream, getOutput } = createFakeResponseStream();
    const event = makeEvent({ authorizer: {} });
    await handleChatStream(event, stream, makeContext());

    const meta = getLastMeta();
    expect(meta?.statusCode).toBe(401);
    expect(meta?.headers?.['Content-Type']).toBe('application/json');
    const body = JSON.parse(getOutput()) as {
      error: { code: string };
      requestId: string;
    };
    expect(body.error.code).toBe('UNAUTHORIZED');
    expect(body.requestId).toBe('req-test-1');
  });

  async function expectInvalidInput(bodyObj: unknown): Promise<void> {
    const { stream, getOutput } = createFakeResponseStream();
    await handleChatStream(makeEvent({ bodyObj }), stream, makeContext());

    const meta = getLastMeta();
    expect(meta?.statusCode).toBe(400);
    expect(meta?.headers?.['Content-Type']).toBe('application/json');

    const output = getOutput();
    expect(output).not.toMatch(/text_delta/);
    expect(output).not.toMatch(/\n\{/);

    const body = JSON.parse(output) as {
      error: { code: string; message: string };
      requestId: string;
    };
    expect(body).toEqual({
      error: {
        code: 'INVALID_INPUT',
        message: expect.any(String),
      },
      requestId: 'req-test-1',
    });
    expect(body.error.message.length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toMatch(/stack|Error:/i);
  }

  it('returns 400 JSON for empty message (no NDJSON)', async () => {
    await expectInvalidInput({ message: '' });
  });

  it('returns 400 JSON for whitespace-only message (no NDJSON)', async () => {
    await expectInvalidInput({ message: '   ' });
    await expectInvalidInput({ message: '\n\t' });
  });

  it('returns 400 JSON for message over 4000 chars (no NDJSON)', async () => {
    await expectInvalidInput({ message: 'x'.repeat(4001) });
  });

  it('returns 400 JSON for non-JSON body (no NDJSON)', async () => {
    const { stream, getOutput } = createFakeResponseStream();
    await handleChatStream(
      makeEvent({ body: '{not-json' }),
      stream,
      makeContext(),
    );
    const meta = getLastMeta();
    expect(meta?.statusCode).toBe(400);
    expect(meta?.headers?.['Content-Type']).toBe('application/json');
    const body = JSON.parse(getOutput()) as {
      error: { code: string };
      requestId: string;
    };
    expect(body.error.code).toBe('INVALID_INPUT');
    expect(body.requestId).toBe('req-test-1');
    expect(getOutput()).not.toMatch(/text_delta/);
  });

  it('accepts a valid trimmed message and streams NDJSON', async () => {
    const { stream, getOutput } = createFakeResponseStream();
    const done = handleChatStream(
      makeEvent({ bodyObj: { message: '  hello  ' } }),
      stream,
      makeContext(),
    );
    await jest.advanceTimersByTimeAsync(DELTA_INTERVAL_MS * 4);
    await done;

    const meta = getLastMeta();
    expect(meta?.statusCode).toBe(200);
    expect(meta?.headers?.['Content-Type']).toBe('application/x-ndjson');
    const events = parseNdjson(getOutput());
    expect(events).toHaveLength(6);
    expect(events[0]?.type).toBe('text_delta');
    expect(events[5]?.type).toBe('done');
  });
});
