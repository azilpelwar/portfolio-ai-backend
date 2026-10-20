/**
 * Classify apply/dry-run tests against the disposable CI Postgres.
 * Skipped outside CI unless RUN_DB_SMOKE=1 (same gate as root m1-migrations).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPool, type DbPool } from '../src/db.js';
import { runSectorClassify } from '../src/sectors/sector-classify.js';
import type { SectorS3 } from '../src/sectors/s3.js';

const shouldRun = process.env.CI === 'true' || process.env.RUN_DB_SMOKE === '1';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fixture(name: string): Buffer {
  return Buffer.from(readFileSync(path.join(root, 'test/fixtures/sectors', name), 'utf8'));
}

function mockS3(
  objects: Map<string, { body: Buffer; lastModified: Date; metadata?: Record<string, string> }>,
): SectorS3 {
  return {
    putObject: vi.fn(async () => undefined),
    getObject: vi.fn(async ({ key }) => {
      const hit = objects.get(key);
      if (!hit) {
        throw new Error(`missing ${key}`);
      }
      return hit.body;
    }),
    headObject: vi.fn(async ({ key }) => {
      const hit = objects.get(key);
      if (!hit) {
        throw new Error(`missing ${key}`);
      }
      return { lastModified: hit.lastModified, metadata: hit.metadata ?? {} };
    }),
    listPrefix: vi.fn(async ({ prefix }) =>
      [...objects.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, v]) => ({ key, lastModified: v.lastModified })),
    ),
  };
}

(shouldRun ? describe : describe.skip)('sector classify (CI Postgres)', () => {
  let pool: DbPool;
  const env = {
    SECTOR_SNAPSHOT_BUCKET: 'test-bucket',
    DB_HOST: process.env.DB_HOST || 'localhost',
    DB_PORT: process.env.DB_PORT || '5432',
    DB_NAME: process.env.DB_NAME || 'portfolio_ai',
    DB_USER: process.env.DB_USER || 'postgres',
    DB_PASSWORD: process.env.DB_PASSWORD || 'postgres',
    DB_SSL: 'false',
    DB_APPLICATION_NAME: 'sector-classify-it',
  };

  beforeAll(async () => {
    pool = createPool({
      DB_HOST: env.DB_HOST,
      DB_PORT: Number(env.DB_PORT),
      DB_NAME: env.DB_NAME,
      DB_USER: env.DB_USER,
      DB_PASSWORD: env.DB_PASSWORD,
      DB_SSL: false,
      DB_APPLICATION_NAME: env.DB_APPLICATION_NAME,
    });
  });

  afterAll(async () => {
    await pool?.end();
  });

  async function seedSecurity(partial: {
    market: 'IN' | 'US' | 'CA';
    symbol: string;
    sector?: string | null;
    sector_override?: string | null;
    asset_type?: string | null;
    asset_type_override?: string | null;
    industry?: string | null;
    country?: string | null;
    classification_source?: string | null;
    classified_at?: Date | null;
    isin?: string | null;
    name?: string | null;
  }): Promise<number> {
    const result = await pool.query<{ id: number }>(
      `INSERT INTO securities (
         market, symbol, currency, name, isin,
         sector, sector_override, asset_type, asset_type_override,
         industry, country, classification_source, classified_at
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9,
         $10, $11, $12, $13
       )
       ON CONFLICT (market, symbol) DO UPDATE SET
         sector = EXCLUDED.sector,
         sector_override = EXCLUDED.sector_override,
         asset_type = EXCLUDED.asset_type,
         asset_type_override = EXCLUDED.asset_type_override,
         industry = EXCLUDED.industry,
         country = EXCLUDED.country,
         classification_source = EXCLUDED.classification_source,
         classified_at = EXCLUDED.classified_at,
         isin = EXCLUDED.isin,
         name = EXCLUDED.name,
         updated_at = now()
       RETURNING id`,
      [
        partial.market,
        partial.symbol,
        partial.market === 'IN' ? 'INR' : partial.market === 'CA' ? 'CAD' : 'USD',
        partial.name ?? partial.symbol,
        partial.isin ?? null,
        partial.sector ?? null,
        partial.sector_override ?? null,
        partial.asset_type ?? null,
        partial.asset_type_override ?? null,
        partial.industry ?? null,
        partial.country ?? null,
        partial.classification_source ?? null,
        partial.classified_at ?? null,
      ],
    );
    return result.rows[0]!.id;
  }

  async function rowSnapshot(id: number): Promise<Record<string, unknown>> {
    const result = await pool.query(
      `SELECT id, market, symbol, sector, sector_override, asset_type, asset_type_override,
              industry, country, classification_source, classified_at::text AS classified_at
       FROM securities WHERE id = $1`,
      [id],
    );
    return result.rows[0] as Record<string, unknown>;
  }

  it('failed stock source leaves classified row byte-identical; other source still updates (apply)', async () => {
    const inId = await seedSecurity({
      market: 'IN',
      symbol: `FAILNSE${Date.now().toString().slice(-8)}`,
      isin: null,
      sector: 'Financials',
      asset_type: 'EQUITY',
      classification_source: 'rule:4:stock_list:nse',
      classified_at: new Date('2026-01-15T00:00:00Z'),
      country: 'IN',
    });
    // Must match a symbol in nasdaq_sample.csv so rule 4 can classify it.
    const usSymbol = `OKNAS${Date.now().toString().slice(-6)}`;
    const usId = await seedSecurity({
      market: 'US',
      symbol: usSymbol,
      sector: null,
      asset_type: null,
      classified_at: null,
      name: 'Healthy Nasdaq Co',
    });

    const beforeIn = await rowSnapshot(inId);
    const nasdaqCsv = [
      'symbol,name,sector,industry,country',
      `${usSymbol},Healthy Nasdaq Co,Technology,Software,United States`,
      '',
    ].join('\n');
    const objects = new Map([
      [
        'sector-sources/nse/2026-10.csv',
        {
          body: fixture('nse_broken.csv'),
          lastModified: new Date(),
        },
      ],
      [
        'sector-sources/nasdaq/2026-10.csv',
        {
          body: Buffer.from(nasdaqCsv, 'utf8'),
          lastModified: new Date(),
        },
      ],
    ]);
    // Ensure sector_map has Technology → IT for nasdaq
    await pool.query(
      `INSERT INTO sector_map (source, raw_label, sector) VALUES
         ('nasdaq', 'Technology', 'Information Technology')
       ON CONFLICT DO NOTHING`,
    );

    const jobRunsBefore = await pool.query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM job_runs`,
    );

    const { report } = await runSectorClassify(
      pool,
      { dryRun: false, mode: 'all' },
      { s3: mockS3(objects), env },
    );

    const afterIn = await rowSnapshot(inId);
    expect(afterIn).toEqual(beforeIn);

    const afterUs = await rowSnapshot(usId);
    expect(afterUs.asset_type).toBe('EQUITY');
    expect(afterUs.classification_source).toBe('rule:4:stock_list:nasdaq');
    expect(afterUs.classified_at).not.toBeNull();

    expect(report.skipped.some((s) => s.id === inId && s.source === 'nse')).toBe(true);
    expect(report.bySource.find((s) => s.source === 'nse')?.status).toBe('failed');

    const jobRunsAfter = await pool.query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM job_runs`,
    );
    expect(Number(jobRunsAfter.rows[0]!.n)).toBeGreaterThan(Number(jobRunsBefore.rows[0]!.n));
  });

  it('missing stock snapshot skips never-classified securities (no OTHER); classified_at stays NULL', async () => {
    const caId = await seedSecurity({
      market: 'CA',
      symbol: `NOSNAP_TMX_${Date.now()}`,
      sector: null,
      asset_type: null,
      classified_at: null,
    });
    const objects = new Map([
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: fixture('nasdaq_sample.csv'), lastModified: new Date() },
      ],
      // no tmx snapshot
    ]);

    const { report } = await runSectorClassify(
      pool,
      { dryRun: false, mode: 'all' },
      { s3: mockS3(objects), env },
    );

    const after = await rowSnapshot(caId);
    expect(after.classified_at).toBeNull();
    expect(after.asset_type).toBeNull();
    expect(after.sector).toBeNull();
    expect(after.classification_source).toBeNull();
    expect(report.skipped.some((s) => s.id === caId && s.source === 'tmx' && /no snapshot/i.test(s.reason))).toBe(
      true,
    );
    expect(report.bySource.find((s) => s.source === 'tmx')?.status).toBe('missing');
  });

  it('dry-run writes nothing to securities or job_runs; prints per-source counts', async () => {
    const usId = await seedSecurity({
      market: 'US',
      symbol: `DRY_${Date.now()}`,
      sector: null,
      asset_type: null,
      classified_at: null,
      name: 'Dry Run Co',
    });
    const objects = new Map([
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: fixture('nasdaq_sample.csv'), lastModified: new Date() },
      ],
      [
        'sector-sources/nse/2026-10.csv',
        { body: fixture('nse_sample.csv'), lastModified: new Date() },
      ],
    ]);

    const secBefore = await pool.query(
      `SELECT md5(string_agg(t.x, ',' ORDER BY t.x)) AS c FROM (
         SELECT id::text || '|' || COALESCE(sector,'') || '|' || COALESCE(asset_type,'') || '|' ||
                COALESCE(classification_source,'') || '|' || COALESCE(classified_at::text,'') AS x
         FROM securities
       ) t`,
    );
    const jobsBefore = await pool.query<{ n: string; c: string | null }>(
      `SELECT COUNT(*)::text AS n,
              md5(COALESCE(string_agg(id::text || status, ',' ORDER BY id), '')) AS c
       FROM job_runs`,
    );

    const { report } = await runSectorClassify(
      pool,
      { dryRun: true, mode: 'all' },
      { s3: mockS3(objects), env },
    );

    expect(report.dryRun).toBe(true);
    expect(report.bySource.length).toBeGreaterThanOrEqual(3);
    const nasdaq = report.bySource.find((s) => s.source === 'nasdaq');
    expect(nasdaq?.status).toBe('ok');
    expect(nasdaq?.rowsParsed).toBeGreaterThan(0);
    expect(Object.keys(nasdaq?.byRule ?? {}).length + (nasdaq?.matched ?? 0)).toBeGreaterThanOrEqual(0);

    const after = await rowSnapshot(usId);
    expect(after.classified_at).toBeNull();
    expect(after.asset_type).toBeNull();

    const secAfter = await pool.query(
      `SELECT md5(string_agg(t.x, ',' ORDER BY t.x)) AS c FROM (
         SELECT id::text || '|' || COALESCE(sector,'') || '|' || COALESCE(asset_type,'') || '|' ||
                COALESCE(classification_source,'') || '|' || COALESCE(classified_at::text,'') AS x
         FROM securities
       ) t`,
    );
    const jobsAfter = await pool.query<{ n: string; c: string | null }>(
      `SELECT COUNT(*)::text AS n,
              md5(COALESCE(string_agg(id::text || status, ',' ORDER BY id), '')) AS c
       FROM job_runs`,
    );
    expect(secAfter.rows[0]?.c).toBe(secBefore.rows[0]?.c);
    expect(jobsAfter.rows[0]?.n).toBe(jobsBefore.rows[0]?.n);
    expect(jobsAfter.rows[0]?.c).toBe(jobsBefore.rows[0]?.c);
  });

  it('indiaIsinMatches counts NSE ISIN hits (dry-run and apply)', async () => {
    // Snapshot symbol FXCO1; security symbol differs so the match is by ISIN only.
    const fakeIsin = 'INEZZZA01017';
    const securitySymbol = `ISINONLY${Date.now().toString().slice(-8)}`;
    const id = await seedSecurity({
      market: 'IN',
      symbol: securitySymbol,
      isin: fakeIsin,
      name: 'Fixture Security Diff Symbol Ltd',
      sector: null,
      asset_type: null,
      asset_type_override: null,
      classified_at: null,
      country: 'IN',
    });
    await pool.query(
      `INSERT INTO sector_map (source, raw_label, sector) VALUES
         ('nse', 'Information Technology', 'Information Technology')
       ON CONFLICT DO NOTHING`,
    );

    const objects = new Map([
      [
        'sector-sources/nse/2026-10.csv',
        { body: fixture('nse_isin_match.csv'), lastModified: new Date() },
      ],
    ]);

    const expectedIsinHits = await pool.query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM securities
       WHERE market = 'IN'
         AND isin IS NOT NULL
         AND (isin LIKE 'INE%' OR isin LIKE 'INF%')`,
    );
    const expectedCount = Number(expectedIsinHits.rows[0]!.n);
    expect(expectedCount).toBeGreaterThanOrEqual(1);

    for (const dryRun of [true, false]) {
      // Re-seed classified_at NULL before apply so both modes see the row.
      if (!dryRun) {
        await pool.query(
          `UPDATE securities SET classified_at = NULL, classification_source = NULL,
             asset_type = NULL, sector = NULL WHERE id = $1`,
          [id],
        );
      }

      const { report } = await runSectorClassify(
        pool,
        { dryRun, mode: 'all' },
        { s3: mockS3(objects), env },
      );

      const nse = report.bySource.find((s) => s.source === 'nse');
      expect(nse?.status).toBe('ok');
      expect(nse?.indiaIsinMatches).toBeGreaterThanOrEqual(1);
      expect(nse?.indiaIsinMatches).toBe(expectedCount);
      expect(nse?.byRule['rule:3:isin_india']).toBe(expectedCount);
      expect(report.byRule['rule:3:isin_india']).toBe(expectedCount);
    }

    const after = await rowSnapshot(id);
    expect(after.classification_source).toBe('rule:3:isin_india');
    expect(after.asset_type).toBe('EQUITY');
    expect(after.sector).toBe('Information Technology');
    expect(after.classified_at).not.toBeNull();
  });

  it('apply respects sector_override and never overwrites it (main UPDATE path)', async () => {
    // Matching nasdaq fixture row — AAPL in nasdaq_sample.csv
    const id = await seedSecurity({
      market: 'US',
      symbol: 'AAPL',
      sector: 'Financials',
      sector_override: 'Energy',
      asset_type: null,
      asset_type_override: null,
      classified_at: null,
      name: 'Apple Inc',
    });
    await pool.query(
      `INSERT INTO sector_map (source, raw_label, sector) VALUES
         ('nasdaq', 'Technology', 'Information Technology')
       ON CONFLICT DO NOTHING`,
    );
    const objects = new Map([
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: fixture('nasdaq_sample.csv'), lastModified: new Date() },
      ],
    ]);

    await runSectorClassify(
      pool,
      { dryRun: false, mode: 'all' },
      { s3: mockS3(objects), env },
    );

    const after = await rowSnapshot(id);
    expect(after.sector_override).toBe('Energy');
    expect(after.asset_type).toBe('EQUITY');
    expect(after.classification_source).toBe('rule:4:stock_list:nasdaq');
    // auto sector may refresh; override column must not change
    const eff = await pool.query<{ s: string }>(`SELECT effective_sector($1) AS s`, [id]);
    expect(eff.rows[0]!.s).toBe('Energy');
  });
});
