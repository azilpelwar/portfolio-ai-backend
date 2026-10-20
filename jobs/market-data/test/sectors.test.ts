import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildSnapshotIndexes,
  decideAssetType,
  indiaIsinAssetType,
  nameTypeSuggestion,
  type SecurityForClassify,
} from '../src/sectors/asset-type.js';
import { parseArgs } from '../src/cli.js';
import { runFetchSources } from '../src/sectors/fetch-sources.js';
import {
  parseNasdaqSectorCsv,
  parseNseSectorCsv,
  parseTmxSectorCsv,
} from '../src/sectors/parsers/index.js';
import { runSectorClassify } from '../src/sectors/sector-classify.js';
import type { SectorS3 } from '../src/sectors/s3.js';
import { SourceLayoutError } from '../src/sectors/types.js';
import type { DbPool, Queryable } from '../src/db.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fixture(name: string): string {
  return readFileSync(path.join(root, 'test/fixtures/sectors', name), 'utf8');
}

function security(partial: Partial<SecurityForClassify> & Pick<SecurityForClassify, 'id' | 'market' | 'symbol'>): SecurityForClassify {
  return {
    exchange: null,
    isin: null,
    name: null,
    asset_type: null,
    asset_type_override: null,
    sector: null,
    sector_override: null,
    industry: null,
    country: null,
    classified_at: null,
    ...partial,
  };
}

describe('sector parsers', () => {
  it('parses NSE fixture', () => {
    const rows = parseNseSectorCsv(fixture('nse_sample.csv'));
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows.find((r) => r.symbol === 'INFY')?.isin).toBe('INE009A01021');
    expect(rows.find((r) => r.symbol === 'INFY')?.rawLabel).toBe('Information Technology');
  });

  it('parses TMX fixture', () => {
    const rows = parseTmxSectorCsv(fixture('tmx_sample.csv'));
    expect(rows.map((r) => r.symbol)).toContain('SHOP');
    expect(rows.find((r) => r.symbol === 'SHOP')?.rawLabel).toBe('Information Technology');
  });

  it('parses Nasdaq fixture', () => {
    const rows = parseNasdaqSectorCsv(fixture('nasdaq_sample.csv'));
    expect(rows.find((r) => r.symbol === 'AAPL')?.rawLabel).toBe('Technology');
  });

  it('throws SourceLayoutError on broken NSE layout', () => {
    expect(() => parseNseSectorCsv(fixture('nse_broken.csv'))).toThrow(SourceLayoutError);
  });

  it('throws SourceLayoutError on broken TMX layout', () => {
    expect(() => parseTmxSectorCsv(fixture('tmx_broken.csv'))).toThrow(SourceLayoutError);
  });

  it('throws SourceLayoutError on broken Nasdaq layout', () => {
    expect(() => parseNasdaqSectorCsv(fixture('nasdaq_broken.csv'))).toThrow(SourceLayoutError);
  });
});

describe('asset-type rules 1–6', () => {
  const emptyIndexes = buildSnapshotIndexes([], []);

  it('rule 1: asset_type_override wins', () => {
    const d = decideAssetType(
      security({ id: 1, market: 'US', symbol: 'X', asset_type_override: 'ETF', asset_type: 'EQUITY' }),
      emptyIndexes,
      () => null,
    );
    expect(d.rule).toBe('rule:1:asset_type_override');
    expect(d.assetType).toBe('ETF');
  });

  it('rule 2: broker type skipped when nothing stored', () => {
    const d = decideAssetType(
      security({ id: 2, market: 'US', symbol: 'AAPL' }),
      emptyIndexes,
      () => null,
    );
    expect(d.rule).not.toBe('rule:2:broker');
  });

  it('rule 3: INE → EQUITY, INF with symbol → ETF', () => {
    expect(
      indiaIsinAssetType(security({ id: 3, market: 'IN', symbol: 'INFY', isin: 'INE009A01021' })),
    ).toBe('EQUITY');
    expect(
      indiaIsinAssetType(
        security({ id: 4, market: 'IN', symbol: 'NIFTYBEES', isin: 'INF204KB14I2', exchange: 'NSE' }),
      ),
    ).toBe('ETF');
  });

  it('rule 4: stock list → EQUITY with mapped sector', () => {
    const nseRows = parseNseSectorCsv(fixture('nse_sample.csv'));
    const indexes = buildSnapshotIndexes([{ source: 'nse', rows: nseRows }], []);
    const d = decideAssetType(
      security({ id: 5, market: 'IN', symbol: 'INFY', isin: 'INE009A01021' }),
      indexes,
      (source, raw) => (source === 'nse' && raw === 'Information Technology' ? 'Information Technology' : null),
    );
    // Rule 3 fires first for INE…
    expect(d.rule).toBe('rule:3:isin_india');
    expect(d.assetType).toBe('EQUITY');
  });

  it('rule 4 without ISIN uses stock list', () => {
    const nasdaqRows = parseNasdaqSectorCsv(fixture('nasdaq_sample.csv'));
    const indexes = buildSnapshotIndexes([{ source: 'nasdaq', rows: nasdaqRows }], []);
    const d = decideAssetType(
      security({ id: 6, market: 'US', symbol: 'AAPL' }),
      indexes,
      (source, raw) => (raw === 'Technology' ? 'Information Technology' : null),
    );
    expect(d.rule).toBe('rule:4:stock_list:nasdaq');
    expect(d.assetType).toBe('EQUITY');
    expect(d.sector).toBe('Information Technology');
  });

  it('rule 5: ETF list → ETF (skips when list empty)', () => {
    const indexes = buildSnapshotIndexes([], [
      { source: 'nasdaq_etf', rows: [{ symbol: 'SPY' }] },
    ]);
    const d = decideAssetType(
      security({ id: 7, market: 'US', symbol: 'SPY' }),
      indexes,
      () => null,
    );
    expect(d.rule).toBe('rule:5:etf_list:nasdaq_etf');
    expect(d.assetType).toBe('ETF');
    expect(d.sector).toBeNull();
  });

  it('rule 6: otherwise OTHER', () => {
    const d = decideAssetType(
      security({ id: 8, market: 'US', symbol: 'ZZZZ' }),
      emptyIndexes,
      () => null,
    );
    expect(d.rule).toBe('rule:6:other');
    expect(d.assetType).toBe('OTHER');
    expect(d.sector).toBe('Unclassified');
  });

  it('name heuristics never assign a type (suggestions only)', () => {
    expect(nameTypeSuggestion('Foo ETF Bar')).toBe('ETF');
    expect(nameTypeSuggestion('NIFTYBEES')).toBe('BEES');
    const d = decideAssetType(
      security({ id: 9, market: 'US', symbol: 'FOO', name: 'Something ETF Trust' }),
      emptyIndexes,
      () => null,
    );
    expect(d.assetType).toBe('OTHER');
    expect(d.rule).toBe('rule:6:other');
  });
});

describe('cli parseArgs sector commands', () => {
  it('parses fetch-sources --dry-run', () => {
    expect(parseArgs(['fetch-sources', '--dry-run'])).toEqual({
      ok: true,
      command: 'fetch-sources',
      options: { dryRun: true },
    });
  });

  it('parses classify modes', () => {
    expect(parseArgs(['classify', '--mode', 'unclassified', '--dry-run'])).toEqual({
      ok: true,
      command: 'classify',
      options: { dryRun: true, mode: 'unclassified' },
    });
  });
});

function mockPool(handlers: {
  query: Queryable['query'];
}): DbPool {
  const client = {
    query: handlers.query,
    release: vi.fn(),
  };
  return {
    connect: vi.fn(async () => client),
    query: handlers.query,
    end: vi.fn(async () => undefined),
  } as unknown as DbPool;
}

describe('fetch-sources (mocked S3 + HTTP)', () => {
  it('keeps previous snapshot when fetch fails and warns when stale', async () => {
    const objects = new Map<string, { body: Buffer; lastModified: Date }>([
      [
        'sector-sources/nse/2025-01.csv',
        {
          body: Buffer.from(fixture('nse_sample.csv')),
          lastModified: new Date('2025-01-01T00:00:00Z'),
        },
      ],
    ]);
    const s3: SectorS3 = {
      putObject: vi.fn(async () => undefined),
      getObject: vi.fn(async ({ key }) => {
        const hit = objects.get(key);
        if (!hit) {
          throw new Error(`missing ${key}`);
        }
        return hit.body;
      }),
      listPrefix: vi.fn(async ({ prefix }) =>
        [...objects.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, v]) => ({ key, lastModified: v.lastModified })),
      ),
    };

    let jobId = 0;
    const pool = mockPool({
      query: vi.fn(async (sql: string) => {
        if (String(sql).includes('INSERT INTO job_runs')) {
          jobId += 1;
          return { rows: [{ id: String(jobId) }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }) as Queryable['query'],
    });

    const { results } = await runFetchSources(
      pool,
      { dryRun: true },
      {
        s3,
        env: { SECTOR_SNAPSHOT_BUCKET: 'test-bucket' },
        now: new Date('2026-10-20T00:00:00Z'),
        fetchText: async () => {
          throw new Error('network down');
        },
      },
    );

    const nse = results.find((r) => r.source === 'nse');
    expect(nse?.ok).toBe(false);
    expect(nse?.previousKey).toBe('sector-sources/nse/2025-01.csv');
    expect(nse?.staleWarning).toBe(true);
    expect(s3.putObject).not.toHaveBeenCalled();
  });
});

describe('classify (mocked S3, no HTTP)', () => {
  it('layout error on one source does not abort others; dry-run writes nothing', async () => {
    const s3: SectorS3 = {
      putObject: vi.fn(async () => undefined),
      getObject: vi.fn(async ({ key }) => {
        if (key.includes('/nse/')) {
          return Buffer.from(fixture('nse_broken.csv'));
        }
        if (key.includes('/nasdaq/')) {
          return Buffer.from(fixture('nasdaq_sample.csv'));
        }
        if (key.includes('/tmx/')) {
          return Buffer.from(fixture('tmx_sample.csv'));
        }
        throw new Error(`unexpected get ${key}`);
      }),
      listPrefix: vi.fn(async ({ prefix }) => {
        if (prefix.includes('nse')) {
          return [{ key: 'sector-sources/nse/2026-10.csv', lastModified: new Date() }];
        }
        if (prefix.includes('nasdaq') && !prefix.includes('etf')) {
          return [{ key: 'sector-sources/nasdaq/2026-10.csv', lastModified: new Date() }];
        }
        if (prefix.includes('tmx') && !prefix.includes('etp')) {
          return [{ key: 'sector-sources/tmx/2026-10.csv', lastModified: new Date() }];
        }
        return [];
      }),
    };

    const updates: unknown[] = [];
    const pool = mockPool({
      query: vi.fn(async (sql: string, params?: readonly unknown[]) => {
        const text = String(sql);
        if (text.includes('INSERT INTO job_runs')) {
          return { rows: [{ id: '1' }], rowCount: 1 };
        }
        if (text.includes('BEGIN') || text.includes('ROLLBACK') || text.includes('COMMIT')) {
          return { rows: [], rowCount: 0 };
        }
        if (text.includes('FROM sector_map')) {
          return {
            rows: [
              { source: 'nasdaq', raw_label: 'Technology', sector: 'Information Technology' },
              { source: 'tmx', raw_label: 'Information Technology', sector: 'Information Technology' },
            ],
            rowCount: 2,
          };
        }
        if (text.includes('FROM securities')) {
          return {
            rows: [
              security({
                id: 10,
                market: 'US',
                symbol: 'AAPL',
                sector_override: 'Energy',
                asset_type_override: null,
              }),
            ],
            rowCount: 1,
          };
        }
        if (text.includes('UPDATE securities')) {
          updates.push(params);
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }) as Queryable['query'],
    });

    const { report } = await runSectorClassify(
      pool,
      { dryRun: true, mode: 'all' },
      { s3, env: { SECTOR_SNAPSHOT_BUCKET: 'test-bucket' } },
    );

    expect(report.sourceErrors.some((e) => e.startsWith('nse:'))).toBe(true);
    expect(report.considered).toBe(1);
    expect(updates).toHaveLength(0); // dry-run
  });

  it('never overwrites sector_override or asset_type_override columns', async () => {
    const s3: SectorS3 = {
      putObject: vi.fn(async () => undefined),
      getObject: vi.fn(async () => Buffer.from(fixture('nasdaq_sample.csv'))),
      listPrefix: vi.fn(async ({ prefix }) => {
        if (prefix.includes('nasdaq') && !prefix.includes('etf')) {
          return [{ key: 'sector-sources/nasdaq/2026-10.csv', lastModified: new Date() }];
        }
        return [];
      }),
    };

    const sqlSeen: string[] = [];
    const pool = mockPool({
      query: vi.fn(async (sql: string) => {
        const text = String(sql);
        sqlSeen.push(text);
        if (text.includes('INSERT INTO job_runs')) {
          return { rows: [{ id: '1' }], rowCount: 1 };
        }
        if (text.includes('FROM sector_map')) {
          return {
            rows: [{ source: 'nasdaq', raw_label: 'Technology', sector: 'Information Technology' }],
            rowCount: 1,
          };
        }
        if (text.includes('FROM securities')) {
          return {
            rows: [
              security({
                id: 11,
                market: 'US',
                symbol: 'AAPL',
                sector_override: 'Energy',
                asset_type_override: 'ETF',
              }),
            ],
            rowCount: 1,
          };
        }
        if (text.includes('UPDATE securities')) {
          expect(text).not.toMatch(/sector_override\s*=/);
          expect(text).not.toMatch(/asset_type_override\s*=/);
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }) as Queryable['query'],
    });

    await runSectorClassify(
      pool,
      { dryRun: false, mode: 'all' },
      { s3, env: { SECTOR_SNAPSHOT_BUCKET: 'test-bucket' } },
    );

    expect(sqlSeen.some((s) => s.includes('UPDATE securities'))).toBe(true);
  });
});
