import { Writable } from 'node:stream';

export type CapturedHttpMeta = {
  statusCode: number;
  headers?: Record<string, string>;
  chunks: Buffer[];
};

/**
 * Install a minimal `awslambda` global for unit tests.
 * Captures HttpResponseStream metadata and written chunks.
 */
export function installFakeAwsLambda(): {
  getLastMeta: () => CapturedHttpMeta | undefined;
} {
  let lastMeta: CapturedHttpMeta | undefined;

  globalThis.awslambda = {
    streamifyResponse(fn) {
      return async (event, context) => {
        const stream = new Writable({
          write(_chunk, _encoding, callback) {
            callback();
          },
        });
        await fn(event, stream, context);
      };
    },
    HttpResponseStream: {
      from(responseStream, metadata) {
        const chunks: Buffer[] = [];
        lastMeta = { ...metadata, chunks };

        const httpStream = new Writable({
          write(chunk, _encoding, callback) {
            const buf = Buffer.isBuffer(chunk)
              ? chunk
              : Buffer.from(String(chunk));
            chunks.push(buf);
            if (typeof responseStream.write === 'function') {
              responseStream.write(buf);
            }
            callback();
          },
        });

        return httpStream;
      },
    },
  };

  return {
    getLastMeta: () => lastMeta,
  };
}
