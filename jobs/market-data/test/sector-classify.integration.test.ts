/**
 * Classify apply/dry-run tests against the disposable CI Postgres.
 * Skipped outside CI unless RUN_DB_SMOKE=1 (same gate as root m1-migrations).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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

  /** Test-owned rows — deleted in afterEach so seeds never leak. */
  const ownedSecurityIds: number[] = [];
  const ownedJobRunIds: number[] = [];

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

  afterEach(async () => {
    if (ownedSecurityIds.length > 0) {
      await pool.query(`DELETE FROM securities WHERE id = ANY($1::int[])`, [ownedSecurityIds]);
      ownedSecurityIds.length = 0;
    }
    if (ownedJobRunIds.length > 0) {
      await pool.query(`DELETE FROM job_runs WHERE id = ANY($1::bigint[])`, [ownedJobRunIds]);
      ownedJobRunIds.length = 0;
    }
  });

  afterAll(async () => {
    await pool?.end();
  });

  function ownedSkipped(
    report: { skipped: Array<{ id: number; source: string; reason: string }> },
  ) {
    return report.skipped.filter((s) => ownedSecurityIds.includes(s.id));
  }

  async function trackJobRuns<T>(fn: () => Promise<T>): Promise<T> {
    const before = await pool.query<{ id: string }>(
      `SELECT id::text AS id FROM job_runs WHERE job_name = 'sector_classify'`,
    );
    const beforeIds = new Set(before.rows.map((r) => r.id));
    const result = await fn();
    const after = await pool.query<{ id: string }>(
      `SELECT id::text AS id FROM job_runs WHERE job_name = 'sector_classify'`,
    );
    for (const row of after.rows) {
      if (!beforeIds.has(row.id)) {
        ownedJobRunIds.push(Number(row.id));
      }
    }
    return result;
  }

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
    const id = result.rows[0]!.id;
    ownedSecurityIds.push(id);
    return id;
  }

  async function rowSnapshot(id: number): Promise<Record<string, unknown>> {
    const result = await pool.query(
      `SELECT id, market, symbol, sector, sector_override, asset_type, asset_type_override,
              industry, country, classification_source, classified_at::text AS classified_at,
              updated_at::text AS updated_at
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
      industry: 'Banks',
    });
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
        { body: fixture('nse_broken.csv'), lastModified: new Date() },
      ],
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: Buffer.from(nasdaqCsv, 'utf8'), lastModified: new Date() },
      ],
    ]);

    const jobRunsBefore = await pool.query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM job_runs`,
    );

    const { report } = await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    expect(await rowSnapshot(inId)).toEqual(beforeIn);
    const afterUs = await rowSnapshot(usId);
    expect(afterUs.asset_type).toBe('EQUITY');
    expect(afterUs.classification_source).toBe('rule:4:stock_list:nasdaq');
    expect(afterUs.classified_at).not.toBeNull();

    const skippedOwned = ownedSkipped(report);
    expect(skippedOwned).toHaveLength(1);
    expect(skippedOwned[0]).toMatchObject({
      id: inId,
      source: 'nse',
      reason: 'snapshot load/parse failed',
    });
    expect(report.bySource.find((s) => s.source === 'nse')?.status).toBe('failed');

    const jobRunsAfter = await pool.query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM job_runs`,
    );
    expect(Number(jobRunsAfter.rows[0]!.n)).toBe(Number(jobRunsBefore.rows[0]!.n) + 1);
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
    ]);

    const { report } = await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    const after = await rowSnapshot(caId);
    expect(after.classified_at).toBeNull();
    expect(after.asset_type).toBeNull();
    expect(after.sector).toBeNull();
    expect(after.classification_source).toBeNull();

    const skippedOwned = ownedSkipped(report);
    expect(skippedOwned).toHaveLength(1);
    expect(skippedOwned[0]).toMatchObject({
      id: caId,
      source: 'tmx',
      reason: 'no snapshot',
    });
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
      industry: null,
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
                COALESCE(industry,'') || '|' ||
                COALESCE(classification_source,'') || '|' || COALESCE(classified_at::text,'') || '|' ||
                COALESCE(updated_at::text,'') AS x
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
    expect(report.bySource.length).toBe(5);
    const nasdaq = report.bySource.find((s) => s.source === 'nasdaq');
    expect(nasdaq?.status).toBe('ok');
    // nasdaq_sample.csv has 4 data rows
    expect(nasdaq?.rowsParsed).toBe(4);
    const nse = report.bySource.find((s) => s.source === 'nse');
    expect(nse?.status).toBe('ok');
    expect(nse?.rowsParsed).toBe(5);

    // Seeded DRY_ is not on nasdaq_sample → OTHER; scope to owned ids.
    expect(ownedSkipped(report)).toHaveLength(0);
    expect(report.otherSecurities.filter((s) => s.id === usId)).toHaveLength(1);

    const after = await rowSnapshot(usId);
    expect(after.classified_at).toBeNull();
    expect(after.asset_type).toBeNull();

    const secAfter = await pool.query(
      `SELECT md5(string_agg(t.x, ',' ORDER BY t.x)) AS c FROM (
         SELECT id::text || '|' || COALESCE(sector,'') || '|' || COALESCE(asset_type,'') || '|' ||
                COALESCE(industry,'') || '|' ||
                COALESCE(classification_source,'') || '|' || COALESCE(classified_at::text,'') || '|' ||
                COALESCE(updated_at::text,'') AS x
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
    const suffix = Date.now().toString().slice(-6);
    const fakeIsin = `INEZZZ${suffix}`.slice(0, 12);
    const securitySymbol = `ISINONLY${suffix}`;
    const nseCsv = [
      'Company Name,Industry,Symbol,Series,ISIN Code',
      `Fixture Co One Ltd,Information Technology,FXCO1,EQ,${fakeIsin}`,
      '',
    ].join('\n');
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

    const objects = new Map([
      [
        'sector-sources/nse/2026-10.csv',
        { body: Buffer.from(nseCsv, 'utf8'), lastModified: new Date() },
      ],
    ]);

    for (const dryRun of [true, false]) {
      if (!dryRun) {
        await pool.query(
          `UPDATE securities SET classified_at = NULL, classification_source = NULL,
             asset_type = NULL, sector = NULL WHERE id = $1`,
          [id],
        );
      }

      const { report } = await trackJobRuns(() =>
        runSectorClassify(pool, { dryRun, mode: 'all' }, { s3: mockS3(objects), env }),
      );

      const nse = report.bySource.find((s) => s.source === 'nse');
      expect(nse?.status).toBe('ok');
      expect(nse?.rowsParsed).toBe(1);
      expect(ownedSkipped(report)).toHaveLength(0);
      // Scoped: this owned row is the ISIN-only rule:3 hit we care about.
      expect(report.otherSecurities.filter((s) => s.id === id)).toHaveLength(0);
    }

    const after = await rowSnapshot(id);
    expect(after.classification_source).toBe('rule:3:isin_india');
    expect(after.asset_type).toBe('EQUITY');
    expect(after.sector).toBe('Information Technology');
    expect(after.classified_at).not.toBeNull();
  });

  it('apply respects sector_override and never overwrites it (main UPDATE path)', async () => {
    const symbol = `OVRD${Date.now().toString().slice(-8)}`;
    const id = await seedSecurity({
      market: 'US',
      symbol,
      sector: 'Financials',
      sector_override: 'Energy',
      asset_type: null,
      asset_type_override: null,
      classified_at: null,
      name: 'Override Test Co',
    });
    const nasdaqCsv = [
      'symbol,name,sector,industry,country',
      `${symbol},Override Test Co,Technology,Software,United States`,
      '',
    ].join('\n');
    const objects = new Map([
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: Buffer.from(nasdaqCsv, 'utf8'), lastModified: new Date() },
      ],
    ]);

    await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    const after = await rowSnapshot(id);
    expect(after.sector_override).toBe('Energy');
    expect(after.asset_type).toBe('EQUITY');
    expect(after.classification_source).toBe('rule:4:stock_list:nasdaq');
    const eff = await pool.query<{ s: string }>(`SELECT effective_sector($1) AS s`, [id]);
    expect(eff.rows[0]!.s).toBe('Energy');
  });

  it('already-classified US missing from valid nasdaq snapshot stays byte-identical (not in snapshot)', async () => {
    const symbol = `MISSUS${Date.now().toString().slice(-8)}`;
    const id = await seedSecurity({
      market: 'US',
      symbol,
      name: 'Missing From Nasdaq Fixture Co',
      sector: 'Financials',
      asset_type: 'EQUITY',
      classification_source: 'rule:4:stock_list:nasdaq',
      classified_at: new Date('2026-02-01T12:00:00Z'),
      country: 'US',
      industry: 'Banks',
    });
    const before = await rowSnapshot(id);
    const objects = new Map([
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: fixture('nasdaq_sample.csv'), lastModified: new Date() },
      ],
    ]);

    for (const dryRun of [true, false]) {
      const { report } = await trackJobRuns(() =>
        runSectorClassify(pool, { dryRun, mode: 'all' }, { s3: mockS3(objects), env }),
      );

      const skippedOwned = ownedSkipped(report);
      expect(skippedOwned).toHaveLength(1);
      expect(skippedOwned[0]).toMatchObject({
        id,
        source: 'nasdaq',
        reason: 'not in snapshot',
      });
      expect(report.otherSecurities.filter((s) => s.id === id)).toHaveLength(0);
      expect(await rowSnapshot(id)).toEqual(before);
      expect(before.industry).toBe('Banks');
      expect(before.updated_at).toBeTruthy();
    }
  });

  it('already-classified INE missing from valid nse snapshot stays byte-identical (not in snapshot)', async () => {
    const suffix = Date.now().toString().slice(-6);
    const fakeIsin = `INEKEEP${suffix}`.slice(0, 12);
    const symbol = `KEEPIN${suffix}`;
    const id = await seedSecurity({
      market: 'IN',
      symbol,
      isin: fakeIsin,
      name: 'Keep Existing India Fixture Ltd',
      sector: 'Financials',
      asset_type: 'EQUITY',
      classification_source: 'rule:3:isin_india',
      classified_at: new Date('2026-03-01T08:00:00Z'),
      country: 'IN',
      industry: 'Banks',
    });
    const before = await rowSnapshot(id);
    const objects = new Map([
      [
        'sector-sources/nse/2026-10.csv',
        { body: fixture('nse_sample.csv'), lastModified: new Date() },
      ],
    ]);

    for (const dryRun of [true, false]) {
      const { report } = await trackJobRuns(() =>
        runSectorClassify(pool, { dryRun, mode: 'all' }, { s3: mockS3(objects), env }),
      );

      const skippedOwned = ownedSkipped(report);
      expect(skippedOwned).toHaveLength(1);
      expect(skippedOwned[0]).toMatchObject({
        id,
        source: 'nse',
        reason: 'not in snapshot',
      });
      expect(report.otherSecurities.filter((s) => s.id === id)).toHaveLength(0);
      expect(await rowSnapshot(id)).toEqual(before);
      expect(before.sector).toBe('Financials');
    }
  });

  it('never-classified missing from valid snapshot falls to OTHER', async () => {
    const symbol = `NEVER${Date.now().toString().slice(-8)}`;
    const id = await seedSecurity({
      market: 'US',
      symbol,
      name: 'Never Classified Missing Co',
      sector: null,
      asset_type: null,
      classified_at: null,
    });
    const objects = new Map([
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: fixture('nasdaq_sample.csv'), lastModified: new Date() },
      ],
    ]);

    const { report } = await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    const after = await rowSnapshot(id);
    expect(after.asset_type).toBe('OTHER');
    expect(after.sector).toBe('Unclassified');
    expect(after.classification_source).toBe('rule:6:other');
    expect(after.classified_at).not.toBeNull();
    expect(ownedSkipped(report)).toHaveLength(0);
    expect(report.otherSecurities.filter((s) => s.id === id)).toHaveLength(1);
  });

  it('never-classified INE missing from valid nse snapshot is EQUITY rule:3 Unclassified', async () => {
    const suffix = Date.now().toString().slice(-6);
    const fakeIsin = `INEORPH${suffix}`.slice(0, 12);
    const symbol = `NEVIN${suffix}`;
    const id = await seedSecurity({
      market: 'IN',
      symbol,
      isin: fakeIsin,
      name: 'Never Classified India Orphan Ltd',
      sector: null,
      asset_type: null,
      classified_at: null,
      country: 'IN',
    });
    const objects = new Map([
      [
        'sector-sources/nse/2026-10.csv',
        { body: fixture('nse_sample.csv'), lastModified: new Date() },
      ],
    ]);

    const { report } = await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    const after = await rowSnapshot(id);
    expect(after.asset_type).toBe('EQUITY');
    expect(after.classification_source).toBe('rule:3:isin_india');
    expect(after.sector).toBe('Unclassified');
    expect(after.classified_at).not.toBeNull();
    expect(ownedSkipped(report)).toHaveLength(0);
    expect(report.otherSecurities.filter((s) => s.id === id)).toHaveLength(0);
  });

  it('rule:6:other row on nasdaq_etf list becomes ETF via rule 5 and is not skipped', async () => {
    const symbol = `ETFUP${Date.now().toString().slice(-6)}`;
    const id = await seedSecurity({
      market: 'US',
      symbol,
      name: 'Former Other Now Etf Co',
      sector: 'Unclassified',
      asset_type: 'OTHER',
      classification_source: 'rule:6:other',
      classified_at: new Date('2026-01-10T00:00:00Z'),
      country: 'US',
    });
    const etfCsv = [
      'symbol,name,sector,industry,country',
      `${symbol},Former Other Now Etf Co,,,United States`,
      '',
    ].join('\n');
    const objects = new Map([
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: fixture('nasdaq_sample.csv'), lastModified: new Date() },
      ],
      [
        'sector-sources/nasdaq_etf/2026-10.csv',
        { body: Buffer.from(etfCsv, 'utf8'), lastModified: new Date() },
      ],
    ]);

    const { report } = await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    const after = await rowSnapshot(id);
    expect(after.asset_type).toBe('ETF');
    expect(after.classification_source).toBe('rule:5:etf_list:nasdaq_etf');
    expect(after.sector).toBeNull();
    expect(ownedSkipped(report)).toHaveLength(0);
    expect(report.skipped.filter((s) => s.id === id && s.reason === 'not in snapshot')).toHaveLength(
      0,
    );
  });

  it('INE rule:3 Unclassified upgrades sector when ISIN appears in a later nse snapshot', async () => {
    const suffix = Date.now().toString().slice(-6);
    const fakeIsin = `INEUPG${suffix}`.slice(0, 12);
    const symbol = `UPGIN${suffix}`;
    const id = await seedSecurity({
      market: 'IN',
      symbol,
      isin: fakeIsin,
      name: 'Upgrade Sector India Ltd',
      sector: 'Unclassified',
      asset_type: 'EQUITY',
      classification_source: 'rule:3:isin_india',
      classified_at: new Date('2026-04-01T00:00:00Z'),
      country: 'IN',
      industry: null,
    });
    const nseCsv = [
      'Company Name,Industry,Symbol,Series,ISIN Code',
      `Upgrade Sector India Ltd,Information Technology,FXUP1,EQ,${fakeIsin}`,
      '',
    ].join('\n');
    const objects = new Map([
      [
        'sector-sources/nse/2026-10.csv',
        { body: Buffer.from(nseCsv, 'utf8'), lastModified: new Date() },
      ],
    ]);

    const { report } = await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    const after = await rowSnapshot(id);
    expect(after.asset_type).toBe('EQUITY');
    expect(after.classification_source).toBe('rule:3:isin_india');
    expect(after.sector).toBe('Information Technology');
    expect(ownedSkipped(report)).toHaveLength(0);
  });

  it('rule-5 ETF missing from stock list is never reported as not in snapshot', async () => {
    const symbol = `ETF5${Date.now().toString().slice(-6)}`;
    const id = await seedSecurity({
      market: 'US',
      symbol,
      name: 'Rule Five Etf Fixture',
      sector: null,
      asset_type: 'ETF',
      classification_source: 'rule:5:etf_list:nasdaq_etf',
      classified_at: new Date('2026-05-01T00:00:00Z'),
      country: 'US',
    });
    const etfCsv = [
      'symbol,name,sector,industry,country',
      `${symbol},Rule Five Etf Fixture,,,United States`,
      '',
    ].join('\n');
    // Valid nasdaq stock snapshot without this symbol; ETF list has it.
    const objects = new Map([
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: fixture('nasdaq_sample.csv'), lastModified: new Date() },
      ],
      [
        'sector-sources/nasdaq_etf/2026-10.csv',
        { body: Buffer.from(etfCsv, 'utf8'), lastModified: new Date() },
      ],
    ]);

    const { report } = await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    expect(ownedSkipped(report)).toHaveLength(0);
    expect(report.skipped.filter((s) => s.id === id && s.reason === 'not in snapshot')).toHaveLength(
      0,
    );
    const after = await rowSnapshot(id);
    expect(after.asset_type).toBe('ETF');
    expect(after.classification_source).toBe('rule:5:etf_list:nasdaq_etf');
  });

  it('already-classified EQUITY kept when decision would fall to OTHER (valid snapshot, not listed)', async () => {
    const symbol = `KEEPO${Date.now().toString().slice(-6)}`;
    const id = await seedSecurity({
      market: 'US',
      symbol,
      name: 'Keep Equity Not Other Co',
      sector: 'Energy',
      asset_type: 'EQUITY',
      classification_source: 'rule:4:stock_list:nasdaq',
      classified_at: new Date('2026-06-01T00:00:00Z'),
      country: 'US',
      industry: 'Oil',
    });
    const before = await rowSnapshot(id);
    const objects = new Map([
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: fixture('nasdaq_sample.csv'), lastModified: new Date() },
      ],
      // no nasdaq_etf — decision is OTHER
    ]);

    const { report } = await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    const skippedOwned = ownedSkipped(report);
    expect(skippedOwned).toHaveLength(1);
    expect(skippedOwned[0]).toMatchObject({
      id,
      source: 'nasdaq',
      reason: 'not in snapshot',
    });
    expect(report.otherSecurities.filter((s) => s.id === id)).toHaveLength(0);
    expect(await rowSnapshot(id)).toEqual(before);
  });

  it('rule 1 override stamps classification_source even when missing from snapshot', async () => {
    const symbol = `R1OV${Date.now().toString().slice(-6)}`;
    const id = await seedSecurity({
      market: 'US',
      symbol,
      name: 'Rule One Override Co',
      sector: 'Financials',
      sector_override: 'Energy',
      asset_type: 'EQUITY',
      asset_type_override: 'EQUITY',
      classification_source: 'rule:4:stock_list:nasdaq',
      classified_at: new Date('2026-07-01T00:00:00Z'),
      country: 'US',
      industry: 'Banks',
    });
    // Valid nasdaq snapshot that does not contain this symbol.
    const objects = new Map([
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: fixture('nasdaq_sample.csv'), lastModified: new Date() },
      ],
    ]);

    const { report } = await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    expect(ownedSkipped(report)).toHaveLength(0);
    const after = await rowSnapshot(id);
    expect(after.classification_source).toBe('rule:1:asset_type_override');
    expect(after.sector).toBe('Financials');
    expect(after.sector_override).toBe('Energy');
    expect(after.asset_type).toBe('EQUITY');
  });

  it('in-snapshot unmapped label keep uses would downgrade (not not in snapshot)', async () => {
    const symbol = `UNMAP${Date.now().toString().slice(-6)}`;
    const id = await seedSecurity({
      market: 'US',
      symbol,
      name: 'Unmapped Label Keep Co',
      sector: 'Financials',
      asset_type: 'EQUITY',
      classification_source: 'rule:4:stock_list:nasdaq',
      classified_at: new Date('2026-08-01T00:00:00Z'),
      country: 'US',
      industry: 'Banks',
    });
    const before = await rowSnapshot(id);
    // Present in snapshot with Miscellaneous — unmapped → EQUITY Unclassified.
    const nasdaqCsv = [
      'symbol,name,sector,industry,country',
      `${symbol},Unmapped Label Keep Co,Miscellaneous,Blank Checks,United States`,
      '',
    ].join('\n');
    const objects = new Map([
      [
        'sector-sources/nasdaq/2026-10.csv',
        { body: Buffer.from(nasdaqCsv, 'utf8'), lastModified: new Date() },
      ],
    ]);

    const { report } = await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    const skippedOwned = ownedSkipped(report);
    expect(skippedOwned).toHaveLength(1);
    expect(skippedOwned[0]?.id).toBe(id);
    expect(skippedOwned[0]?.source).toBe('nasdaq');
    expect(skippedOwned[0]?.reason).toBe('would downgrade (unmapped label)');
    expect(await rowSnapshot(id)).toEqual(before);
  });

  it('INE symbol hit without ISIN hit is would downgrade (no ISIN hit)', async () => {
    const suffix = Date.now().toString().slice(-5);
    const symbol = `NOISIN${suffix}`;
    const securityIsin = `INEA${suffix}XXXX`.slice(0, 12);
    const snapshotIsin = `INEB${suffix}YYYY`.slice(0, 12);
    const id = await seedSecurity({
      market: 'IN',
      symbol,
      isin: securityIsin,
      name: 'Symbol Only India Co',
      sector: 'Financials',
      asset_type: 'EQUITY',
      classification_source: 'rule:3:isin_india',
      classified_at: new Date('2026-08-01T00:00:00Z'),
      country: 'IN',
      industry: 'Banks',
    });
    const before = await rowSnapshot(id);
    const nseCsv = [
      'Company Name,Industry,Symbol,Series,ISIN Code',
      `Symbol Only India Co,Information Technology,${symbol},EQ,${snapshotIsin}`,
      '',
    ].join('\n');
    const objects = new Map([
      [
        'sector-sources/nse/2026-10.csv',
        { body: Buffer.from(nseCsv, 'utf8'), lastModified: new Date() },
      ],
    ]);

    const { report } = await trackJobRuns(() =>
      runSectorClassify(pool, { dryRun: false, mode: 'all' }, { s3: mockS3(objects), env }),
    );

    const skippedOwned = ownedSkipped(report);
    expect(skippedOwned).toHaveLength(1);
    expect(skippedOwned[0]?.id).toBe(id);
    expect(skippedOwned[0]?.source).toBe('nse');
    expect(skippedOwned[0]?.reason).toBe('would downgrade (no ISIN hit)');
    expect(await rowSnapshot(id)).toEqual(before);
  });
});
