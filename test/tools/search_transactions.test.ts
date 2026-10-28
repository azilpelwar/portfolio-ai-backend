/**
 * search_transactions: cosine cutoff, currency, SQL totals, truncation, scoping.
 */
import { deterministicEmbedding, setEmbedderForTests } from '../../src/agent/kb/embed';
import { runTool } from '../../src/agent/tools/registry';
import { registerSearchTools } from '../../src/agent/tools/registerSearchTools';
import {
  FOOTNOTE_SEARCH_FX_UNAVAILABLE,
  MAX_COSINE_DISTANCE,
} from '../../src/agent/tools/search_transactions';
import { roundDisplay } from '../../src/agent/tools/shared/footnotes';
import {
  closeToolsDb,
  ctxFor,
  expectNoOtherUser,
  getToolsClient,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_USER,
} from './harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('search_transactions.test: CI=true but shouldRunToolsDb is false');
}

type SearchResult = {
  rows: Array<{
    id: string;
    description: string | null;
    amount: number;
    currency: string;
  }>;
  totalsByCurrency: Array<{ currency: string; total: number; count: number }>;
  totalInDisplayCurrency?: number;
  truncated?: true;
  footnotes?: string[];
  message?: string;
};

function cosineDistance(left: number[], right: number[]): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i] ?? 0;
    const b = right[i] ?? 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  return 1 - dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

describe('MAX_COSINE_DISTANCE', () => {
  it('keeps the coffee fixtures and drops rent and groceries', () => {
    const coffee = deterministicEmbedding('coffee');
    const starbucks = deterministicEmbedding('STARBUCKS #1234');
    const tims = deterministicEmbedding('TIM HORTONS #0567');
    const rent = deterministicEmbedding('RENT PAYMENT');
    const groceries = deterministicEmbedding('GROCERY STORE');
    expect(MAX_COSINE_DISTANCE).toBe(0.55);
    expect(cosineDistance(coffee, starbucks)).toBeLessThan(MAX_COSINE_DISTANCE);
    expect(cosineDistance(coffee, tims)).toBeLessThan(MAX_COSINE_DISTANCE);
    expect(cosineDistance(coffee, rent)).toBeGreaterThan(MAX_COSINE_DISTANCE);
    expect(cosineDistance(coffee, groceries)).toBeGreaterThan(MAX_COSINE_DISTANCE);
  });
});

function vectorOf(text: string): string {
  return `[${deterministicEmbedding(text).join(',')}]`;
}

async function setEmbedding(id: string, text: string): Promise<void> {
  await getToolsClient().query(
    `UPDATE bank_transactions
        SET description_embedding = $2::vector
      WHERE id = $1`,
    [id, vectorOf(text)],
  );
}

(shouldRunToolsDb ? describe : describe.skip)('search_transactions', () => {
  beforeAll(async () => {
    await seedToolsDb();
    setEmbedderForTests(async (text) => deterministicEmbedding(text));
    registerSearchTools();
    const client = getToolsClient();
    await client.query(
      `UPDATE bank_transactions
          SET description = 'GROCERY STORE'
        WHERE id = 'bt_tools_a_01'`,
    );
    await client.query(
      `UPDATE bank_transactions
          SET description = 'RENT PAYMENT'
        WHERE id = 'bt_tools_a_04'`,
    );
    await setEmbedding('bt_tools_a_sbux', 'STARBUCKS #1234');
    await setEmbedding('bt_tools_a_tims', 'TIM HORTONS #0567');
    await setEmbedding('bt_tools_a_01', 'GROCERY STORE');
    await setEmbedding('bt_tools_a_04', 'RENT PAYMENT');
    await setEmbedding('bt_tools_b_01', 'coffee');
  });

  afterAll(async () => {
    setEmbedderForTests(null);
    await closeToolsDb();
  });

  afterEach(async () => {
    await getToolsClient().query(
      `DELETE FROM bank_transactions
        WHERE id LIKE 'bt_tools_a_fx_%'
           OR id LIKE 'bt_tools_a_zu_%'
           OR id LIKE 'bt_tools_b_zu_%'`,
    );
    await getToolsClient().query(
      `DELETE FROM bank_accounts WHERE id = 'ba_tools_a_inr'`,
    );
  });

  it('coffee search skips rent and groceries and returns currency plus the CAD total', async () => {
    const result = (await runTool(
      'search_transactions',
      { query: 'coffee' },
      ctxFor('A'),
    )) as SearchResult;
    expect(result.rows.map((row) => row.description).sort()).toEqual([
      'STARBUCKS #1234',
      'TIM HORTONS #0567',
    ]);
    expect(result.rows.map((row) => row.currency)).toEqual(['CAD', 'CAD']);
    expect(result.totalsByCurrency).toEqual([{ currency: 'CAD', total: 7, count: 2 }]);
    expect(result.totalInDisplayCurrency).toBe(7);
    expect(result.truncated).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain('RENT PAYMENT');
    expect(JSON.stringify(result)).not.toContain('GROCERY STORE');
    expectNoOtherUser(result);
  });

  it('sums mixed CAD and INR in SQL, including the converted total', async () => {
    const client = getToolsClient();
    await client.query(
      `INSERT INTO bank_accounts (
         id, user_id, bank_name, account_type, account_number_last4, currency,
         current_balance, source, is_active
       ) VALUES (
         'ba_tools_a_inr', 'user_tools_a', 'Harness Bank A INR', 'savings', '0003', 'INR',
         1000, 'manual', true
       )`,
    );
    await client.query(
      `INSERT INTO bank_transactions (
         id, bank_account_id, user_id, transaction_date, description, amount,
         transaction_type, category, confidence_score
       ) VALUES
         ('bt_tools_a_fx_cad', 'ba_tools_a', 'user_tools_a', '2026-10-15',
          'STARBUCKS MIX', 10.00, 'debit', 'dining', 0.9),
         ('bt_tools_a_fx_inr', 'ba_tools_a_inr', 'user_tools_a', '2026-10-15',
          'TIM HORTONS MIX', 1000.00, 'debit', 'dining', 0.9)`,
    );
    await setEmbedding('bt_tools_a_fx_cad', 'STARBUCKS MIX');
    await setEmbedding('bt_tools_a_fx_inr', 'TIM HORTONS MIX');

    const result = (await runTool(
      'search_transactions',
      { query: 'coffee', from: '2026-10-15', to: '2026-10-15' },
      ctxFor('A', 'USD'),
    )) as SearchResult;

    expect(result.rows.map((row) => row.currency).sort()).toEqual(['CAD', 'INR']);
    expect(result.totalsByCurrency).toEqual([
      { currency: 'CAD', total: 10, count: 1 },
      { currency: 'INR', total: 1000, count: 1 },
    ]);
    // 2026-10-15 seed rates: CAD→USD 0.73529412, INR→USD 0.01197605.
    const expected = roundDisplay(10 * 0.73529412 + 1000 * 0.01197605);
    expect(expected).toBe(19.33);
    expect(result.totalInDisplayCurrency).toBe(expected);
    expect(result.footnotes).toBeUndefined();
    expectNoOtherUser(result);
  });

  it('omits the converted total and adds a footnote when an FX rate is missing', async () => {
    const client = getToolsClient();
    await client.query(
      `INSERT INTO bank_transactions (
         id, bank_account_id, user_id, transaction_date, description, amount,
         transaction_type, category, confidence_score
       ) VALUES (
         'bt_tools_a_fx_gap', 'ba_tools_a', 'user_tools_a', '2026-09-28',
         'STARBUCKS GAP', 8.00, 'debit', 'dining', 0.9
       )`,
    );
    await setEmbedding('bt_tools_a_fx_gap', 'STARBUCKS GAP');

    const result = (await runTool(
      'search_transactions',
      { query: 'coffee', from: '2026-09-28', to: '2026-09-28' },
      ctxFor('A', 'USD'),
    )) as SearchResult;

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.currency).toBe('CAD');
    expect(result.totalsByCurrency).toEqual([{ currency: 'CAD', total: 8, count: 1 }]);
    expect(result.totalInDisplayCurrency).toBeUndefined();
    expect(result.footnotes).toEqual([FOOTNOTE_SEARCH_FX_UNAVAILABLE]);
  });

  it('sets truncated when more than 20 rows match and does not count another user', async () => {
    const client = getToolsClient();
    await client.query(
      `INSERT INTO bank_transactions (
         id, bank_account_id, user_id, transaction_date, description, amount,
         transaction_type, category, confidence_score
       )
       SELECT 'bt_tools_a_zu_' || lpad(gs::text, 2, '0'),
              'ba_tools_a',
              $1,
              DATE '2026-10-15',
              'zzzzuniq purchase ' || gs,
              1.00,
              'debit',
              'transfer',
              0.9
         FROM generate_series(1, 21) AS gs`,
      [TOOLS_USER.A],
    );
    await client.query(
      `INSERT INTO bank_transactions (
         id, bank_account_id, user_id, transaction_date, description, amount,
         transaction_type, category, confidence_score
       )
       SELECT 'bt_tools_b_zu_' || lpad(gs::text, 2, '0'),
              'ba_tools_b',
              $1,
              DATE '2026-10-15',
              'zzzzuniq leak ' || gs,
              50.00,
              'debit',
              'transfer',
              0.9
         FROM generate_series(1, 3) AS gs`,
      [TOOLS_USER.B],
    );

    const result = (await runTool(
      'search_transactions',
      { query: 'zzzzuniq' },
      ctxFor('A'),
    )) as SearchResult;

    expect(result.truncated).toBe(true);
    expect(result.rows).toHaveLength(20);
    expect(result.rows.every((row) => row.currency === 'CAD')).toBe(true);
    expect(result.totalsByCurrency).toEqual([{ currency: 'CAD', total: 21, count: 21 }]);
    expect(result.totalInDisplayCurrency).toBe(21);
    expect(JSON.stringify(result)).not.toContain('zzzzuniq leak');
    expect(JSON.stringify(result)).not.toContain(TOOLS_USER.B);
    expectNoOtherUser(result);
  });
});
