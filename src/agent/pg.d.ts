declare module 'pg' {
  export type QueryResultRow = Record<string, unknown>;

  export type QueryResult<T extends QueryResultRow = QueryResultRow> = {
    rows: T[];
    rowCount: number | null;
  };

  export type PoolClient = {
    query: (
      queryText: string,
      values?: unknown[],
    ) => Promise<QueryResult>;
    release: () => void;
  };

  export class Pool {
    constructor(config?: Record<string, unknown>);
    query(
      queryText: string,
      values?: unknown[],
    ): Promise<QueryResult>;
    connect(): Promise<PoolClient>;
    end(): Promise<void>;
    on(event: string, listener: (...args: unknown[]) => void): void;
  }
}
