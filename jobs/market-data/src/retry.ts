import { log } from './logger.js';

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function fetchBuffer(
  url: string,
  init: RequestInit,
  options: { retries: number; timeoutMs?: number; retryOn429?: boolean; provider: string; target: string },
): Promise<{ status: number; body: Buffer; contentType: string }> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const started = Date.now();
  let lastError: unknown;
  for (let attempt = 0; attempt <= options.retries; attempt += 1) {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      const body = Buffer.from(await response.arrayBuffer());
      const retry429 = options.retryOn429 !== false && response.status === 429;
      const retry = retry429 || response.status >= 500;
      if (retry && attempt < options.retries) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      log('info', {
        event: 'fetch',
        provider: options.provider,
        target: options.target,
        status: response.status,
        ms: Date.now() - started,
      });
      return {
        status: response.status,
        body,
        contentType: response.headers.get('content-type') ?? '',
      };
    } catch (err) {
      lastError = err;
      if (attempt < options.retries) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
    }
  }
  log('info', {
    event: 'fetch',
    provider: options.provider,
    target: options.target,
    status: 'error',
    ms: Date.now() - started,
  });
  const message = lastError instanceof Error ? lastError.message : 'fetch failed';
  throw new Error(message);
}
