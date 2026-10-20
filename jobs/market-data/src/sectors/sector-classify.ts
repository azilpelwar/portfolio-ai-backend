import { DateTime } from 'luxon';
import type { DbPool, Queryable } from '../db.js';
import { finishJobRun, insertJobRun } from '../job-run.js';
import { log, safeError } from '../logger.js';
import { applySectorClassification } from '../securities.js';
import {
  buildSnapshotIndexes,
  decideAssetType,
  nameTypeSuggestion,
  type SecurityForClassify,
} from './asset-type.js';
import { parseSectorSource } from './parsers/index.js';
import { createSectorS3, readLatestSnapshot, type SectorS3 } from './s3.js';
import { requireSectorBucket } from './sources.js';
import {
  ETF_SOURCES,
  STOCK_SOURCES,
  type ClassifyOptions,
  type ClassifyReport,
  type ParsedSectorRow,
  type SectorSource,
} from './types.js';

export interface ClassifyDeps {
  s3?: SectorS3;
  env?: NodeJS.ProcessEnv;
  now?: Date;
}

async function loadSectorMap(db: Queryable): Promise<Map<string, string>> {
  const result = await db.query<{ source: string; raw_label: string; sector: string }>(
    `SELECT source, raw_label, sector FROM sector_map`,
  );
  return new Map(result.rows.map((r) => [`${r.source}\0${r.raw_label}`, r.sector]));
}

function mapSector(
  map: Map<string, string>,
  source: SectorSource,
  rawLabel: string,
): string | null {
  return map.get(`${source}\0${rawLabel}`) ?? null;
}

async function loadSnapshots(
  s3: SectorS3,
  bucket: string,
): Promise<{
  stock: Array<{ source: SectorSource; rows: ParsedSectorRow[] }>;
  etf: Array<{ source: SectorSource; rows: ParsedSectorRow[] }>;
  errors: string[];
  unmappedLabels: Set<string>;
}> {
  const stock: Array<{ source: SectorSource; rows: ParsedSectorRow[] }> = [];
  const etf: Array<{ source: SectorSource; rows: ParsedSectorRow[] }> = [];
  const errors: string[] = [];
  const unmappedLabels = new Set<string>();

  for (const source of STOCK_SOURCES) {
    try {
      const snap = await readLatestSnapshot(s3, bucket, source);
      if (!snap) {
        errors.push(`${source}: no snapshot`);
        continue;
      }
      const rows = parseSectorSource(source, snap.body.toString('utf8'));
      stock.push({ source, rows });
    } catch (err) {
      errors.push(`${source}: ${safeError(err)}`);
      log('error', {
        event: 'sector_classify_snapshot_failed',
        source,
        message: safeError(err),
      });
    }
  }

  for (const source of ETF_SOURCES) {
    try {
      const snap = await readLatestSnapshot(s3, bucket, source);
      if (!snap) {
        // Rule 5 skipped when list missing — note, do not fail the run.
        log('warn', {
          event: 'sector_classify_etf_snapshot_missing',
          source,
          message: 'ETF list snapshot missing; rule 5 skips this provider',
        });
        continue;
      }
      const rows = parseSectorSource(source, snap.body.toString('utf8'));
      etf.push({ source, rows });
    } catch (err) {
      errors.push(`${source}: ${safeError(err)}`);
      log('warn', {
        event: 'sector_classify_etf_snapshot_failed',
        source,
        message: safeError(err),
      });
    }
  }

  return { stock, etf, errors, unmappedLabels };
}

/**
 * Classify securities from the latest S3 snapshots only (never live HTTP).
 * Modes: all | unclassified (classified_at IS NULL).
 * One DB transaction for the whole classify run; snapshot parse errors per source
 * are collected and that source's rows are skipped.
 */
export async function runSectorClassify(
  pool: DbPool,
  options: ClassifyOptions,
  deps: ClassifyDeps = {},
): Promise<{ code: number; report: ClassifyReport }> {
  const env = deps.env ?? process.env;
  const bucket = requireSectorBucket(env);
  const s3 = deps.s3 ?? createSectorS3();
  const now = deps.now ?? new Date();
  const runDate = DateTime.fromJSDate(now, { zone: 'utc' }).toISODate() ?? currentDateFallback(now);

  const jobId = await insertJobRun(pool, 'sector_classify', runDate);
  const report: ClassifyReport = {
    mode: options.mode,
    dryRun: options.dryRun,
    considered: 0,
    updated: 0,
    byRule: {},
    unmappedLabels: [],
    otherSecurities: [],
    nameSuggestions: [],
    sourceErrors: [],
  };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const loaded = await loadSnapshots(s3, bucket);
    report.sourceErrors = loaded.errors;
    const sectorMap = await loadSectorMap(client);
    const indexes = buildSnapshotIndexes(loaded.stock, loaded.etf);

    // Unmapped labels (incl. empty) → Unclassified + logged; never guessed or dropped.
    const unmapped = new Set<string>();
    for (const { source, rows } of loaded.stock) {
      for (const row of rows) {
        const label = (row.rawLabel ?? '').trim();
        if (!label || mapSector(sectorMap, source, label) == null) {
          unmapped.add(label ? `${source}:${label}` : `${source}:(empty)`);
        }
      }
    }
    report.unmappedLabels = [...unmapped].sort();
    if (report.unmappedLabels.length > 0) {
      log('warn', {
        event: 'sector_unmapped_labels',
        labels: report.unmappedLabels,
        message: 'Unmapped labels stay Unclassified for Ankur to map',
      });
    }

    const securities = await client.query<SecurityForClassify>(
      options.mode === 'unclassified'
        ? `SELECT id, market, symbol, exchange, isin, name,
                  asset_type, asset_type_override, sector, sector_override,
                  industry, country, classified_at
           FROM securities
           WHERE classified_at IS NULL
           ORDER BY id`
        : `SELECT id, market, symbol, exchange, isin, name,
                  asset_type, asset_type_override, sector, sector_override,
                  industry, country, classified_at
           FROM securities
           ORDER BY id`,
    );

    report.considered = securities.rows.length;

    for (const security of securities.rows) {
      const decision = decideAssetType(security, indexes, (source, raw) =>
        mapSector(sectorMap, source, raw),
      );
      report.byRule[decision.rule] = (report.byRule[decision.rule] ?? 0) + 1;

      if (decision.assetType === 'OTHER') {
        report.otherSecurities.push({
          id: security.id,
          market: security.market,
          symbol: security.symbol,
        });
      }

      const hint = nameTypeSuggestion(security.name);
      if (hint) {
        report.nameSuggestions.push({
          id: security.id,
          market: security.market,
          symbol: security.symbol,
          name: security.name ?? '',
          hint,
        });
      }

      // Never overwrite non-null overrides — applySectorClassification omits those columns.
      // When asset_type_override is set (rule 1), still stamp classification_source.
      const wrote = await applySectorClassification(
        client,
        {
          securityId: security.id,
          sector: decision.sector,
          industry: decision.industry,
          country: decision.country,
          assetType: decision.assetType,
          classificationSource: decision.rule,
          skipAssetTypeWrite: decision.rule === 'rule:1:asset_type_override',
          // Preserve existing sector when sector_override is set and type is EQUITY?
          // Spec: never overwrite sector_override; auto sector may still refresh.
        },
        options.dryRun,
      );
      if (wrote) {
        report.updated += 1;
      }
    }

    if (options.dryRun) {
      await client.query('ROLLBACK');
    } else {
      await client.query('COMMIT');
    }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    const message = safeError(err);
    log('error', { event: 'sector_classify_failed', message });
    await finishJobRun(pool, jobId, 'failed', report, message);
    client.release();
    return { code: 1, report };
  }
  client.release();

  printClassifyReport(report);
  await finishJobRun(
    pool,
    jobId,
    report.sourceErrors.length > 0 && report.updated === 0 ? 'partial' : 'succeeded',
    report,
    report.sourceErrors.length > 0 ? report.sourceErrors.join('; ') : null,
  );

  return { code: 0, report };
}

function printClassifyReport(report: ClassifyReport): void {
  const mode = report.dryRun ? 'dry-run' : 'apply';
  process.stdout.write(`\nsector classify (${mode}, mode=${report.mode})\n`);
  process.stdout.write(
    `  considered=${report.considered} updated=${report.updated}\n`,
  );
  process.stdout.write(`  byRule=${JSON.stringify(report.byRule)}\n`);
  if (report.unmappedLabels.length > 0) {
    process.stdout.write(`  unmapped labels: ${report.unmappedLabels.join(', ')}\n`);
  }
  if (report.otherSecurities.length > 0) {
    process.stdout.write(
      `  OTHER (${report.otherSecurities.length}): ${report.otherSecurities
        .slice(0, 20)
        .map((s) => `${s.market}:${s.symbol}`)
        .join(', ')}${report.otherSecurities.length > 20 ? '…' : ''}\n`,
    );
  }
  if (report.nameSuggestions.length > 0) {
    process.stdout.write(
      `  name suggestions (not written): ${report.nameSuggestions
        .slice(0, 20)
        .map((s) => `${s.market}:${s.symbol}~${s.hint}`)
        .join(', ')}${report.nameSuggestions.length > 20 ? '…' : ''}\n`,
    );
  }
  if (report.sourceErrors.length > 0) {
    process.stdout.write(`  source errors: ${report.sourceErrors.join(' | ')}\n`);
  }
}

function currentDateFallback(now: Date): string {
  return now.toISOString().slice(0, 10);
}
