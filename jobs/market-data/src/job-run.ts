import type { Queryable } from './db.js';

export async function insertJobRun(
  pool: Queryable,
  jobName: string,
  runDate: string,
): Promise<number> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO job_runs (job_name, run_date, status)
     VALUES ($1, $2, 'running')
     RETURNING id`,
    [jobName, runDate],
  );
  const id = result.rows[0]?.id;
  if (!id) {
    throw new Error('job_runs insert returned no id');
  }
  return Number(id);
}

export async function finishJobRun(
  pool: Queryable,
  id: number,
  status: 'succeeded' | 'partial' | 'failed',
  stats: unknown,
  error: string | null,
): Promise<void> {
  await pool.query(
    `UPDATE job_runs
     SET status = $2, finished_at = now(), stats = $3::jsonb, error = $4
     WHERE id = $1`,
    [id, status, JSON.stringify(stats), error],
  );
}

export async function alphaVantageCallsToday(pool: Queryable, runDate: string): Promise<number> {
  const result = await pool.query<{ calls: string }>(
    `SELECT COALESCE(SUM(COALESCE((stats->'providerCalls'->>'alphavantage')::int, 0)), 0)::text AS calls
     FROM job_runs
     WHERE run_date = $1`,
    [runDate],
  );
  return Number(result.rows[0]?.calls ?? 0);
}
