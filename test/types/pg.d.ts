/**
 * Minimal `pg` typings for tool harness tests.
 * Root package does not depend on `@types/pg` (only allowed new dep is
 * zod-to-json-schema); this ambient module is test-only.
 */
declare module 'pg' {
  export type ClientConfig = {
    host?: string;
    port?: number;
    database?: string;
    user?: string;
    password?: string;
    ssl?: boolean | { rejectUnauthorized?: boolean };
  };

  export class Client {
    constructor(config?: ClientConfig);
    connect(): Promise<void>;
    end(): Promise<void>;
    query<T extends Record<string, unknown> = Record<string, unknown>>(
      queryText: string,
      values?: unknown[],
    ): Promise<{ rows: T[] }>;
  }
}
