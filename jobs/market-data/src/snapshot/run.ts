import { loadCommandConfig } from '../config.js';
import { acquireJobLock, createPool, releaseJobLock, type Queryable } from '../db.js';
import { todayToronto } from '../dates.js';
import { finishJobRun, insertJobRun } from '../job-run.js';
import { log, safeError } from '../logger.js';
import { classifyHolding, isPartialStatus, type HoldingStatus } from './classify.js';
import { emptySnapshotStats, type SnapshotStats } from './stats.js';
import {
  CLASSIFY_SQL,
  DELETE_HOLDING_SNAPSHOTS_SQL,
  DELETE_PORTFOLIO_SNAPSHOTS_SQL,
  GATE_SQL,
  INSERT_HOLDING_SNAPSHOTS_SQL,
  INSERT_PORTFOLIO_SNAPSHOTS_SQL,
  UPDATE_HOLDINGS_SQL,
} from './sql.js';

const GATE_ERROR = 'market data sync has not succeeded today';
const APPLICATION_NAME = 'capitalpulse-portfolio-snapshot';

export interface SnapshotOptions {
  force: boolean;
  dryRun: boolean;
}

interface ClassifyRow {
  holding_id: number;
  user_id: string;
  security_id: number | null;
  symbol: string;
  currency: string;
  is_active: boolean | null;
  security_currency: string | null;
  price_date: string | null;
  market_last_date: string | null;
}

function finishStatus(stats: SnapshotStats): 'succeeded' | 'partial' {
  const partial = (Object.keys(stats.byStatus) as HoldingStatus[]).some(
    (status) => isPartialStatus(status) && stats.byStatus[status] > 0,
  );
  return partial ? 'partial' : 'succeeded';
}

async function classify(client: Queryable, snapshotDate: string, stats: SnapshotStats): Promise<void> {
  const result = await client.query<ClassifyRow>(CLASSIFY_SQL);
  const users = new Set<string>();
  for (const row of result.rows) {
    users.add(row.user_id);
    const status = classifyHolding({
      securityId: row.security_id,
      isActive: row.is_active,
      holdingCurrency: row.currency,
      securityCurrency: row.security_currency,
      priceDate: row.price_date,
      marketLastTradingDate: row.market_last_date,
      snapshotDate,
    });
    stats.byStatus[status] += 1;
    if (status === 'unsupported') {
      stats.skippedUnsupported.push(row.symbol);
    } else if (isPartialStatus(status)) {
      stats.unpriced.push({ symbol: row.symbol, currency: row.currency, status });
    }
  }
  stats.users = users.size;
  stats.holdingsTotal = result.rows.length;
}

async function writeSnapshots(client: Queryable, snapshotDate: string, stats: SnapshotStats): Promise<void> {
  const updated = await client.query(UPDATE_HOLDINGS_SQL);
  await client.query(DELETE_HOLDING_SNAPSHOTS_SQL, [snapshotDate]);
  const holdings = await client.query(INSERT_HOLDING_SNAPSHOTS_SQL, [snapshotDate]);
  await client.query(DELETE_PORTFOLIO_SNAPSHOTS_SQL, [snapshotDate]);
  const portfolios = await client.query(INSERT_PORTFOLIO_SNAPSHOTS_SQL, [snapshotDate]);
  stats.holdingsUpdated = updated.rowCount ?? 0;
  stats.holdingSnapshotRows = holdings.rowCount ?? 0;
  stats.portfolioSnapshotRows = portfolios.rowCount ?? 0;
}

export async function runPortfolioSnapshot(options: SnapshotOptions): Promise<number> {
  const started = Date.now();
  let config;
  try {
    config = loadCommandConfig('portfolio-snapshot');
  } catch (err) {
    log('error', { event: 'config', message: safeError(err) });
    return 1;
  }

  const pool = createPool({ ...config, DB_APPLICATION_NAME: APPLICATION_NAME });
  let lockClient: Awaited<ReturnType<typeof acquireJobLock>> = null;

  try {
    lockClient = await acquireJobLock(pool, 'portfolio_snapshot');
    if (!lockClient) {
      log('info', { event: 'lock_busy', job: 'portfolio_snapshot' });
      return 0;
    }
    return await runLocked(lockClient, options, started);
  } catch (err) {
    log('error', { event: 'done', status: 'failed', message: safeError(err), durationMs: Date.now() - started });
    return 1;
  } finally {
    if (lockClient) {
      await releaseJobLock(lockClient, 'portfolio_snapshot').catch((err: unknown) => {
        log('error', { event: 'unlock_failed', message: safeError(err) });
      });
    }
    await pool.end();
  }
}

async function runLocked(
  client: Queryable,
  options: SnapshotOptions,
  started: number,
): Promise<number> {
  const snapshotDate = todayToronto();
  const stats = emptySnapshotStats(snapshotDate, options.force);
  let jobId: number | null = null;
  let open = false;

  const rollback = async () => {
    if (!open) {
      return;
    }
    open = false;
    await client.query('ROLLBACK');
  };

  try {
    if (options.dryRun) {
      await client.query('BEGIN');
      open = true;
    }

    jobId = await insertJobRun(client, 'portfolio_snapshot', snapshotDate);

    if (!options.force) {
      const gate = await client.query(GATE_SQL, [snapshotDate]);
      if ((gate.rowCount ?? 0) === 0) {
        stats.durationMs = Date.now() - started;
        await finishJobRun(client, jobId, 'failed', stats, GATE_ERROR);
        await rollback();
        log('error', { event: 'done', status: 'failed', message: GATE_ERROR, ...stats });
        return 1;
      }
    }

    await classify(client, snapshotDate, stats);

    if (!options.dryRun) {
      await client.query('BEGIN');
      open = true;
    }

    await writeSnapshots(client, snapshotDate, stats);
    stats.durationMs = Date.now() - started;
    const status = finishStatus(stats);
    await finishJobRun(client, jobId, status, stats, null);

    if (options.dryRun) {
      await rollback();
    } else {
      await client.query('COMMIT');
      open = false;
    }

    log('info', { event: 'done', status, ...stats });
    return 0;
  } catch (err) {
    const message = safeError(err);
    await rollback();
    stats.durationMs = Date.now() - started;
    if (!options.dryRun && jobId != null) {
      await finishJobRun(client, jobId, 'failed', stats, message).catch((finishErr: unknown) => {
        log('error', { event: 'job_run_finish_failed', message: safeError(finishErr) });
      });
    }
    log('error', { event: 'done', status: 'failed', message, ...stats });
    return 1;
  }
}
