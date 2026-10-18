import type { DbPool } from './db.js';
import type { PriceBar } from './types.js';

const BATCH = 500;

export async function upsertPrices(pool: DbPool, bars: PriceBar[], dryRun: boolean): Promise<number> {
  const usable = bars.filter((bar) => bar.close > 0 && bar.priceDate);
  if (dryRun || usable.length === 0) {
    return usable.length;
  }

  let written = 0;
  for (let offset = 0; offset < usable.length; offset += BATCH) {
    const batch = usable.slice(offset, offset + BATCH);
    const values: unknown[] = [];
    const tuples = batch.map((bar, index) => {
      const base = index * 10;
      values.push(
        bar.securityId,
        bar.priceDate,
        bar.close,
        bar.prevClose,
        bar.open,
        bar.high,
        bar.low,
        bar.volume == null ? null : Math.round(bar.volume),
        true,
        bar.source,
      );
      const slots = Array.from({ length: 10 }, (_, slot) => `$${base + slot + 1}`);
      return `(${slots.join(', ')})`;
    });
    const result = await pool.query(
      `INSERT INTO security_prices
         (security_id, price_date, close, prev_close, open, high, low, volume, is_final, source)
       VALUES ${tuples.join(', ')}
       ON CONFLICT (security_id, price_date) DO UPDATE SET
         close = EXCLUDED.close,
         prev_close = COALESCE(EXCLUDED.prev_close, security_prices.prev_close),
         open = EXCLUDED.open,
         high = EXCLUDED.high,
         low = EXCLUDED.low,
         volume = EXCLUDED.volume,
         is_final = true,
         source = EXCLUDED.source,
         fetched_at = now()
       WHERE security_prices.source = EXCLUDED.source OR EXCLUDED.source <> 'yahoo'`,
      values,
    );
    written += result.rowCount ?? 0;
  }
  return written;
}

export async function fillMissingPrevClose(pool: DbPool, securityIds: number[], dryRun: boolean): Promise<void> {
  if (dryRun || securityIds.length === 0) {
    return;
  }
  await pool.query(
    `WITH prev AS (
       SELECT security_id, price_date,
              lag(close) OVER (PARTITION BY security_id ORDER BY price_date) AS prev_close
       FROM security_prices
       WHERE security_id = ANY($1::int[])
     )
     UPDATE security_prices sp
     SET prev_close = prev.prev_close
     FROM prev
     WHERE sp.security_id = prev.security_id
       AND sp.price_date = prev.price_date
       AND sp.prev_close IS NULL
       AND prev.prev_close IS NOT NULL`,
    [securityIds],
  );
}

export async function refreshCoverage(
  pool: DbPool,
  securityIds: number[],
  dryRun: boolean,
  failedIds: readonly number[] = [],
): Promise<void> {
  if (dryRun || securityIds.length === 0) {
    return;
  }
  await pool.query(
    `UPDATE securities s SET
       first_price_date = bounds.min_date,
       last_price_date = bounds.max_date,
       last_priced_at = now(),
       last_price_error = CASE
         WHEN s.id = ANY($2::int[]) THEN s.last_price_error
         ELSE NULL
       END,
       updated_at = now()
     FROM (
       SELECT security_id, MIN(price_date) AS min_date, MAX(price_date) AS max_date
       FROM security_prices
       WHERE security_id = ANY($1::int[])
       GROUP BY security_id
     ) bounds
     WHERE s.id = bounds.security_id`,
    [securityIds, failedIds],
  );
}

export async function setPriceError(
  pool: DbPool,
  securityId: number,
  message: string,
  dryRun: boolean,
): Promise<void> {
  if (dryRun || securityId <= 0) {
    return;
  }
  await pool.query(
    `UPDATE securities
     SET last_price_error = $2, last_priced_at = now(), updated_at = now()
     WHERE id = $1`,
    [securityId, message.slice(0, 300)],
  );
}

export async function pricedIdsOnDate(pool: DbPool, securityIds: number[], priceDate: string): Promise<Set<number>> {
  if (securityIds.length === 0) {
    return new Set();
  }
  const result = await pool.query<{ security_id: number }>(
    `SELECT security_id
     FROM security_prices
     WHERE price_date = $2
       AND security_id = ANY($1::int[])`,
    [securityIds, priceDate],
  );
  return new Set(result.rows.map((row) => row.security_id));
}
