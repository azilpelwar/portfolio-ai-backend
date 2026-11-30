import { closeAgentPool, getAgentPool } from '../../src/agent/db.js';

const KEYS = ['CI', 'DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'] as const;

describe('getAgentPool', () => {
  const saved: Partial<Record<(typeof KEYS)[number], string | undefined>> = {};

  beforeEach(() => {
    for (const key of KEYS) {
      saved[key] = process.env[key];
    }
  });

  afterEach(async () => {
    for (const key of KEYS) {
      const value = saved[key];
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    await closeAgentPool();
  });

  it('fails fast outside CI when DB_* is missing and does not echo values', async () => {
    delete process.env.CI;
    delete process.env.DB_HOST;
    process.env.DB_PASSWORD = 'super-secret-value';
    await closeAgentPool();

    expect(() => getAgentPool()).toThrow(/DB_HOST/);
    try {
      getAgentPool();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      expect(message).not.toContain('super-secret-value');
    }
  });

  it('allows missing DB_* when CI=true', async () => {
    process.env.CI = 'true';
    delete process.env.DB_HOST;
    await closeAgentPool();
    expect(() => getAgentPool()).not.toThrow();
    await closeAgentPool();
  });
});
