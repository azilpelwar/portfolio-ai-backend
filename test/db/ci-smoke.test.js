/**
 * Trivial CI DB smoke: connect with the same env vars Jest receives and
 * assert base + migration tables exist. Skipped outside CI unless
 * RUN_DB_SMOKE=1 (local disposable Postgres).
 */
const { Client } = require('pg');

const shouldRun = process.env.CI === 'true' || process.env.RUN_DB_SMOKE === '1';

function createClient() {
  return new Client({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME || 'portfolio_ai',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  });
}

(shouldRun ? describe : describe.skip)('CI disposable Postgres smoke', () => {
  let client;

  beforeAll(async () => {
    client = createClient();
    await client.connect();
  });

  afterAll(async () => {
    if (client) {
      await client.end();
    }
  });

  it('has users (base schema) and securities (001 migration)', async () => {
    const result = await client.query(`
      SELECT
        to_regclass('public.users') AS users,
        to_regclass('public.securities') AS securities
    `);
    expect(result.rows[0].users).toBe('users');
    expect(result.rows[0].securities).toBe('securities');
  });
});
