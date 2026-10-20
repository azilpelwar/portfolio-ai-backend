const {
  ALLOWED_DB_HOSTS,
  assertSafeCiDbTarget,
} = require('../../scripts/db-ci-setup');

describe('assertSafeCiDbTarget', () => {
  const safeEnv = {
    CI: 'true',
    DB_HOST: 'localhost',
    DB_SSL: 'false',
  };

  it('allows CI + loopback host + non-SSL', () => {
    for (const host of ALLOWED_DB_HOSTS) {
      expect(
        assertSafeCiDbTarget({ ...safeEnv, DB_HOST: host }),
      ).toEqual({ ok: true });
    }
    // Default host when DB_HOST omitted is localhost
    expect(assertSafeCiDbTarget({ CI: 'true', DB_SSL: 'false' })).toEqual({
      ok: true,
    });
  });

  it('refuses when CI is not true', () => {
    const result = assertSafeCiDbTarget({
      ...safeEnv,
      CI: undefined,
    });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/CI must be exactly "true"/);
  });

  it('refuses ALLOW_DB_CI_SETUP alone (CI still required)', () => {
    const result = assertSafeCiDbTarget({
      CI: 'false',
      ALLOW_DB_CI_SETUP: '1',
      DB_HOST: 'localhost',
      DB_SSL: 'false',
    });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/CI must be exactly "true"/);
  });

  it('refuses non-local DB_HOST', () => {
    const result = assertSafeCiDbTarget({
      ...safeEnv,
      DB_HOST: 'db.example.com',
    });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/DB_HOST must be one of/);
    expect(result.message).toMatch(/db\.example\.com/);
  });

  it('refuses when DB_SSL is true', () => {
    const result = assertSafeCiDbTarget({
      ...safeEnv,
      DB_SSL: 'true',
    });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/DB_SSL must not be "true"/);
  });

  it('reports all failing conditions together', () => {
    const result = assertSafeCiDbTarget({
      CI: 'no',
      DB_HOST: 'prod-rds.amazonaws.com',
      DB_SSL: 'true',
    });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/CI must be exactly "true"/);
    expect(result.message).toMatch(/DB_HOST must be one of/);
    expect(result.message).toMatch(/DB_SSL must not be "true"/);
  });
});
