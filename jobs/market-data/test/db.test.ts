import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../src/config.js';
import { createPool } from '../src/db.js';

const { constructed } = vi.hoisted(() => ({
  constructed: [] as unknown[],
}));

vi.mock('pg', () => ({
  default: {
    types: {
      setTypeParser: () => undefined,
    },
    Pool: class Pool {
      constructor(options: unknown) {
        constructed.push(options);
      }
    },
  },
}));

function config(): Config {
  return {
    DB_HOST: 'db.example',
    DB_PORT: 5432,
    DB_NAME: 'portfolio_ai',
    DB_USER: 'portfolio_user',
    DB_PASSWORD: 'secret',
    DB_SSL: false,
    LOG_LEVEL: 'info',
    DB_APPLICATION_NAME: 'capitalpulse-market-data',
    DRY_RUN: false,
  };
}

describe('createPool', () => {
  beforeEach(() => {
    constructed.length = 0;
  });

  it('sets connection and statement timeouts', () => {
    createPool(config());
    expect(constructed).toEqual([
      {
        host: 'db.example',
        port: 5432,
        database: 'portfolio_ai',
        user: 'portfolio_user',
        password: 'secret',
        ssl: false,
        max: 5,
        application_name: 'capitalpulse-market-data',
        connectionTimeoutMillis: 15_000,
        statement_timeout: 120_000,
        idle_in_transaction_session_timeout: 60_000,
      },
    ]);
  });
});
