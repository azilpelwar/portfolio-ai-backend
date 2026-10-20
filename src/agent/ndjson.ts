import type { Writable } from 'node:stream';
import type { StreamEvent } from './contract.js';

/**
 * Write one NDJSON line (JSON object + newline) to a writable stream.
 */
export function writeNdjsonLine(stream: Writable, event: StreamEvent): void {
  stream.write(`${JSON.stringify(event)}\n`);
}

/**
 * Sleep helper used between hello-world deltas (and later heartbeats).
 */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
