import { DateTime } from 'luxon';
import type { DbPool } from '../db.js';
import { finishJobRun, insertJobRun } from '../job-run.js';
import { log, safeError } from '../logger.js';
import { fetchText, type FetchTextFn } from './http.js';
import { contentTypeForExt, normalizeDownload } from './normalize.js';
import { createSectorS3, listLatestSnapshot, type SectorS3 } from './s3.js';
import {
  SOURCE_DEFINITIONS,
  STALE_SNAPSHOT_DAYS,
  ageDays,
  currentYearMonth,
  requireSectorBucket,
  resolveSourceUrl,
  snapshotKey,
} from './sources.js';
import type { FetchSourcesOptions, SourceFetchResult } from './types.js';

export interface FetchSourcesDeps {
  s3?: SectorS3;
  fetchText?: FetchTextFn;
  env?: NodeJS.ProcessEnv;
  now?: Date;
}

/**
 * Download every sector source and write monthly S3 snapshots.
 * On failure: keep the previous snapshot, warn with age, continue other sources.
 * Snapshot older than 45 days → warning recorded in job_runs.stats.
 */
export async function runFetchSources(
  pool: DbPool,
  options: FetchSourcesOptions,
  deps: FetchSourcesDeps = {},
): Promise<{ code: number; results: SourceFetchResult[] }> {
  const env = deps.env ?? process.env;
  const bucket = requireSectorBucket(env);
  const s3 = deps.s3 ?? createSectorS3();
  const httpGet = deps.fetchText ?? fetchText;
  const now = deps.now ?? new Date();
  const yyyyMm = currentYearMonth(now);
  const runDate = DateTime.fromJSDate(now, { zone: 'utc' }).toISODate() ?? yyyyMm;

  const jobId = await insertJobRun(pool, 'sector_fetch_sources', runDate);
  const results: SourceFetchResult[] = [];
  const staleWarnings: string[] = [];

  for (const def of SOURCE_DEFINITIONS) {
    const previous = await listLatestSnapshot(s3, bucket, def.source).catch(() => null);
    const previousAge = previous ? ageDays(previous.lastModified, now) : null;
    const result: SourceFetchResult = {
      source: def.source,
      ok: false,
      wrote: false,
      previousKey: previous?.key,
      previousAgeDays: previousAge,
      laptopFetch: def.laptopFetch,
    };

    try {
      const url = resolveSourceUrl(def, env);
      if (!url) {
        throw new Error(
          def.laptopFetch
            ? `no URL configured (laptop-fetch; set ${def.urlEnvVar ?? 'URL'} or upload a snapshot manually)`
            : 'no URL configured',
        );
      }

      const raw = await httpGet(url);
      const body = normalizeDownload(def, raw);
      const key = snapshotKey(def.source, yyyyMm, def.ext);
      result.key = key;
      result.bytes = body.length;

      if (!options.dryRun) {
        await s3.putObject({
          bucket,
          key,
          body,
          contentType: contentTypeForExt(def.ext),
        });
        result.wrote = true;
      }

      result.ok = true;
      // After a successful write (or dry-run success), age is current.
      if (!options.dryRun) {
        result.previousAgeDays = 0;
      }
    } catch (err) {
      result.error = safeError(err);
      result.ok = false;
      log('warn', {
        event: 'sector_fetch_source_failed',
        source: def.source,
        message: result.error,
        previousKey: result.previousKey,
        previousAgeDays: previousAge,
        laptopFetch: def.laptopFetch,
      });
      if (previousAge != null && previousAge >= STALE_SNAPSHOT_DAYS) {
        result.staleWarning = true;
        staleWarnings.push(
          `${def.source}: using snapshot age ${previousAge}d (>= ${STALE_SNAPSHOT_DAYS}d)`,
        );
      } else if (!previous) {
        staleWarnings.push(`${def.source}: fetch failed and no previous snapshot`);
      }
    }

    if (
      result.ok === false &&
      previousAge != null &&
      previousAge >= STALE_SNAPSHOT_DAYS &&
      !result.staleWarning
    ) {
      result.staleWarning = true;
      staleWarnings.push(
        `${def.source}: snapshot age ${previousAge}d (>= ${STALE_SNAPSHOT_DAYS}d)`,
      );
    }

    // Also warn when the newest snapshot (even if fetch succeeded previously) is stale
    // and this run did not refresh it (dry-run success without write still checks prior).
    if (result.ok && options.dryRun && previousAge != null && previousAge >= STALE_SNAPSHOT_DAYS) {
      result.staleWarning = true;
      staleWarnings.push(
        `${def.source}: newest snapshot age ${previousAge}d (>= ${STALE_SNAPSHOT_DAYS}d)`,
      );
    }

    results.push(result);
    log('info', { event: 'sector_fetch_source', dryRun: options.dryRun, ...result });
  }

  printFetchSummary(results, options.dryRun);

  const anyOk = results.some((r) => r.ok);
  const allOk = results.every((r) => r.ok);
  const status = allOk ? 'succeeded' : anyOk ? 'partial' : 'failed';
  await finishJobRun(
    pool,
    jobId,
    status,
    {
      dryRun: options.dryRun,
      results,
      staleWarnings,
    },
    staleWarnings.length > 0 ? staleWarnings.join('; ') : null,
  );

  return { code: allOk || anyOk ? 0 : 1, results };
}

function printFetchSummary(results: SourceFetchResult[], dryRun: boolean): void {
  const mode = dryRun ? 'dry-run' : 'apply';
  process.stdout.write(`\nsector fetch-sources (${mode})\n`);
  for (const r of results) {
    process.stdout.write(
      [
        `  ${r.source}:`,
        r.ok ? 'ok' : 'FAILED',
        r.wrote ? 'wrote' : dryRun && r.ok ? 'no-write' : '',
        r.key ? `key=${r.key}` : '',
        r.bytes != null ? `bytes=${r.bytes}` : '',
        r.previousAgeDays != null ? `prevAgeDays=${r.previousAgeDays}` : '',
        r.staleWarning ? 'STALE' : '',
        r.laptopFetch ? 'laptop-fetch' : '',
        r.error ? `error=${r.error}` : '',
      ]
        .filter(Boolean)
        .join(' ') + '\n',
    );
  }
}
