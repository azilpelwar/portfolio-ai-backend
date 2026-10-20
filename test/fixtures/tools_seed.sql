-- =============================================================================
-- M2 tool-test seed (fake data only). Loaded by test/tools/harness.ts after
-- CI has applied schema.sql + migrations. Never run against a real database.
--
-- Fixed calendar: as-of / newest price date = 2026-10-15.
-- FX gaps (USD→CAD):
--   ≤5 days: no rate on 2026-10-12; nearest earlier is 2026-10-10 (2 days).
--   >5 days: no rate on 2026-09-28; nearest earlier is 2026-09-20 (8 days).
-- =============================================================================

-- Wipe prior tool-seed rows so seedToolsDb() is idempotent on a disposable DB.
DELETE FROM watchlist
 WHERE user_id IN ('user_tools_a', 'user_tools_b');
DELETE FROM bank_transactions
 WHERE user_id IN ('user_tools_a', 'user_tools_b');
DELETE FROM bank_accounts
 WHERE user_id IN ('user_tools_a', 'user_tools_b');
DELETE FROM holding_snapshots
 WHERE user_id IN ('user_tools_a', 'user_tools_b');
DELETE FROM portfolio_snapshots
 WHERE user_id IN ('user_tools_a', 'user_tools_b');
DELETE FROM holdings
 WHERE user_id IN ('user_tools_a', 'user_tools_b');
DELETE FROM pending_actions
 WHERE user_id IN ('user_tools_a', 'user_tools_b');
DELETE FROM messages
 WHERE user_id IN ('user_tools_a', 'user_tools_b');
DELETE FROM conversations
 WHERE user_id IN ('user_tools_a', 'user_tools_b');
DELETE FROM portfolios
 WHERE user_id IN ('user_tools_a', 'user_tools_b');
DELETE FROM users
 WHERE user_id IN ('user_tools_a', 'user_tools_b');

-- Securities used only by this seed (stable symbols; delete then re-insert).
DELETE FROM security_prices
 WHERE security_id IN (
   SELECT id FROM securities
    WHERE symbol IN (
      'AAPL', 'SHOP', 'INFY', 'VTI', 'INEUNC', 'FLAT', 'NOPRICE', 'BONLY'
    )
      AND market IN ('US', 'CA', 'IN')
 );
DELETE FROM securities
 WHERE symbol IN (
   'AAPL', 'SHOP', 'INFY', 'VTI', 'INEUNC', 'FLAT', 'NOPRICE', 'BONLY'
 )
   AND market IN ('US', 'CA', 'IN');

DELETE FROM fx_rates
 WHERE source = 'tools_seed';

-- -----------------------------------------------------------------------------
-- Users A and B
-- -----------------------------------------------------------------------------
INSERT INTO users (user_id, first_name, last_name, email) VALUES
  ('user_tools_a', 'Tools', 'Alpha', 'tools-a@example.test'),
  ('user_tools_b', 'Tools', 'Beta',  'tools-b@example.test');

INSERT INTO portfolios (user_id, name, description) VALUES
  ('user_tools_a', 'A Portfolio', 'Tool harness user A'),
  ('user_tools_b', 'B Portfolio', 'Tool harness user B');

INSERT INTO conversations (user_id, title) VALUES
  ('user_tools_a', 'Harness A'),
  ('user_tools_b', 'Harness B');

-- -----------------------------------------------------------------------------
-- Securities
--   SHOP on US + CA  → same symbol, two exchanges (AMBIGUOUS_SYMBOL case)
--   VTI               → ETF
--   INEUNC            → India (INE), sector stored as 'Unclassified'
--   NOPRICE           → security with no security_prices rows
--   FLAT              → used for cost-basis = price holding
-- -----------------------------------------------------------------------------
INSERT INTO securities (
  market, symbol, exchange, currency, name, sector, asset_type, country, classified_at
) VALUES
  ('US', 'AAPL',    'NASDAQ', 'USD', 'Apple Inc.',              'Information Technology', 'EQUITY', 'US', '2026-10-01T00:00:00Z'),
  ('US', 'SHOP',    'NYSE',   'USD', 'Shopify Inc. (US)',       'Information Technology', 'EQUITY', 'US', '2026-10-01T00:00:00Z'),
  ('CA', 'SHOP',    'TSX',    'CAD', 'Shopify Inc. (CA)',       'Information Technology', 'EQUITY', 'CA', '2026-10-01T00:00:00Z'),
  ('IN', 'INFY',    'NSE',    'INR', 'Infosys Limited',         'Information Technology', 'EQUITY', 'IN', '2026-10-01T00:00:00Z'),
  ('US', 'VTI',     'NYSE',   'USD', 'Vanguard Total Stock',    'Financials',             'ETF',    'US', '2026-10-01T00:00:00Z'),
  ('IN', 'INEUNC',  'NSE',    'INR', 'Unclassified India Co',   'Unclassified',           'EQUITY', 'IN', '2026-10-01T00:00:00Z'),
  ('US', 'FLAT',    'NYSE',   'USD', 'Flat Gain Corp',          'Industrials',            'EQUITY', 'US', '2026-10-01T00:00:00Z'),
  ('US', 'NOPRICE', 'NYSE',   'USD', 'No Price Yet Inc',        'Materials',              'EQUITY', 'US', '2026-10-01T00:00:00Z'),
  ('US', 'BONLY',   'NASDAQ', 'USD', 'Beta Only Corp',          'Energy',                 'EQUITY', 'US', '2026-10-01T00:00:00Z');

-- Prices on as-of date 2026-10-15 (NOPRICE intentionally has none).
INSERT INTO security_prices (security_id, price_date, close, prev_close, source)
SELECT s.id, d.price_date, d.close, d.prev_close, 'tools_seed'
FROM securities s
JOIN (
  VALUES
    ('US', 'AAPL',  DATE '2026-10-15', 190.00::numeric, 188.00::numeric),
    ('US', 'AAPL',  DATE '2026-10-14', 188.00::numeric, 187.00::numeric),
    ('US', 'SHOP',  DATE '2026-10-15',  80.00::numeric,  79.00::numeric),
    ('CA', 'SHOP',  DATE '2026-10-15', 110.00::numeric, 109.00::numeric),
    ('IN', 'INFY',  DATE '2026-10-15',1500.00::numeric,1490.00::numeric),
    ('US', 'VTI',   DATE '2026-10-15', 250.00::numeric, 249.00::numeric),
    ('IN', 'INEUNC',DATE '2026-10-15', 100.00::numeric,  99.00::numeric),
    ('US', 'FLAT',  DATE '2026-10-15',  50.00::numeric,  50.00::numeric),
    ('US', 'BONLY', DATE '2026-10-15',  25.00::numeric,  24.00::numeric)
) AS d(market, symbol, price_date, close, prev_close)
  ON s.market = d.market AND s.symbol = d.symbol;

UPDATE securities s
SET first_price_date = p.mn, last_price_date = p.mx, last_priced_at = '2026-10-15T20:00:00Z'
FROM (
  SELECT security_id, MIN(price_date) AS mn, MAX(price_date) AS mx
  FROM security_prices
  GROUP BY security_id
) p
WHERE s.id = p.security_id
  AND s.symbol IN ('AAPL', 'SHOP', 'INFY', 'VTI', 'INEUNC', 'FLAT', 'BONLY');

-- -----------------------------------------------------------------------------
-- FX rates (USD-based + every pair among USD/CAD/INR on as-of)
-- Gaps documented above for USD→CAD.
-- -----------------------------------------------------------------------------
INSERT INTO fx_rates (base, quote, rate_date, rate, source) VALUES
  -- Continuous recent USD→CAD / USD→INR
  ('USD', 'CAD', '2026-10-15', 1.36000000, 'tools_seed'),
  ('USD', 'INR', '2026-10-15', 83.50000000, 'tools_seed'),
  ('USD', 'CAD', '2026-10-14', 1.35800000, 'tools_seed'),
  ('USD', 'INR', '2026-10-14', 83.40000000, 'tools_seed'),
  ('USD', 'CAD', '2026-10-13', 1.35700000, 'tools_seed'),
  ('USD', 'INR', '2026-10-13', 83.30000000, 'tools_seed'),
  -- ≤5-day gap support: rate on 2026-10-10; no USD→CAD on 2026-10-11 or 2026-10-12
  ('USD', 'CAD', '2026-10-10', 1.35000000, 'tools_seed'),
  ('USD', 'INR', '2026-10-10', 83.00000000, 'tools_seed'),
  ('USD', 'CAD', '2026-10-09', 1.34900000, 'tools_seed'),
  ('USD', 'INR', '2026-10-09', 82.90000000, 'tools_seed'),
  -- >5-day gap support: last USD→CAD before 2026-09-28 is 2026-09-20 (8 days)
  ('USD', 'CAD', '2026-09-20', 1.34000000, 'tools_seed'),
  ('USD', 'INR', '2026-09-20', 82.00000000, 'tools_seed'),
  ('USD', 'CAD', '2026-09-19', 1.33900000, 'tools_seed'),
  ('USD', 'INR', '2026-09-19', 81.90000000, 'tools_seed'),
  -- Reverse + cross pairs on as-of so every USD/CAD/INR pair exists
  ('CAD', 'USD', '2026-10-15', 0.73529412, 'tools_seed'),
  ('INR', 'USD', '2026-10-15', 0.01197605, 'tools_seed'),
  ('CAD', 'INR', '2026-10-15', 61.39705882, 'tools_seed'),
  ('INR', 'CAD', '2026-10-15', 0.01628743, 'tools_seed');

-- -----------------------------------------------------------------------------
-- Holdings for user A (covers every seed edge case)
-- -----------------------------------------------------------------------------
INSERT INTO holdings (
  user_id, portfolio_id, symbol, company_name, shares, average_price, current_price,
  currency, broker_source, security_id, total_invested, current_value
)
SELECT
  'user_tools_a',
  p.id,
  h.symbol,
  h.company_name,
  h.shares,
  h.average_price,
  h.current_price,
  h.currency,
  h.broker_source,
  s.id,
  h.shares * h.average_price,
  CASE WHEN h.current_price IS NULL THEN NULL ELSE h.shares * h.current_price END
FROM portfolios p
CROSS JOIN (
  VALUES
    -- USD holding
    ('AAPL',    'Apple Inc.',            10::numeric, 150.00::numeric, 190.00::numeric, 'USD', 'manual', 'US',   'AAPL'),
    -- CAD holding (SHOP.TO / CA listing)
    ('SHOP',    'Shopify Inc. (CA)',      20::numeric,  90.00::numeric, 110.00::numeric, 'CAD', 'manual', 'CA',   'SHOP'),
    -- INR holding
    ('INFY',    'Infosys Limited',        50::numeric,1200.00::numeric,1500.00::numeric, 'INR', 'manual', 'IN',   'INFY'),
    -- ETF
    ('VTI',     'Vanguard Total Stock',    5::numeric, 240.00::numeric, 250.00::numeric, 'USD', 'manual', 'US',   'VTI'),
    -- INE row stored as sector 'Unclassified'
    ('INEUNC',  'Unclassified India Co', 100::numeric,  80.00::numeric, 100.00::numeric, 'INR', 'manual', 'IN',   'INEUNC'),
    -- cost basis = price → gain fields should be null (not 0)
    ('FLAT',    'Flat Gain Corp',         10::numeric,  50.00::numeric,  50.00::numeric, 'USD', 'manual', 'US',   'FLAT'),
    -- no price yet (current_price NULL; security has no security_prices)
    ('NOPRICE', 'No Price Yet Inc',        8::numeric,  40.00::numeric, NULL::numeric,   'USD', 'manual', 'US',   'NOPRICE')
) AS h(symbol, company_name, shares, average_price, current_price, currency, broker_source, market, sec_symbol)
JOIN securities s ON s.market = h.market AND s.symbol = h.sec_symbol
WHERE p.user_id = 'user_tools_a';

-- Holding with null security_id (raw symbol only)
INSERT INTO holdings (
  user_id, portfolio_id, symbol, company_name, shares, average_price, current_price,
  currency, broker_source, security_id, total_invested, current_value
)
SELECT
  'user_tools_a', p.id, 'ORPHAN', 'Orphan Symbol Co', 3, 10.00, 12.00,
  'USD', 'manual', NULL, 30.00, 36.00
FROM portfolios p
WHERE p.user_id = 'user_tools_a';

-- User B holdings (must never appear in A's tool results)
INSERT INTO holdings (
  user_id, portfolio_id, symbol, company_name, shares, average_price, current_price,
  currency, broker_source, security_id, total_invested, current_value
)
SELECT
  'user_tools_b', p.id, 'BONLY', 'Beta Only Corp', 100, 20.00, 25.00,
  'USD', 'manual', s.id, 2000.00, 2500.00
FROM portfolios p
JOIN securities s ON s.market = 'US' AND s.symbol = 'BONLY'
WHERE p.user_id = 'user_tools_b';

-- -----------------------------------------------------------------------------
-- Bank account + ~20 transactions for user A; a few for B
-- -----------------------------------------------------------------------------
INSERT INTO bank_accounts (
  id, user_id, bank_name, account_type, account_number_last4, currency,
  current_balance, source, is_active
) VALUES
  ('ba_tools_a', 'user_tools_a', 'Harness Bank A', 'checking', '0001', 'CAD', 5000.00, 'manual', true),
  ('ba_tools_b', 'user_tools_b', 'Harness Bank B', 'checking', '0002', 'USD', 1000.00, 'manual', true);

INSERT INTO bank_transactions (
  id, bank_account_id, user_id, transaction_date, description, amount,
  transaction_type, category, confidence_score
)
SELECT
  'bt_tools_a_' || lpad(gs::text, 2, '0'),
  'ba_tools_a',
  'user_tools_a',
  DATE '2026-10-01' + (gs - 1),
  'Harness txn A #' || gs,
  (10 + gs)::numeric,
  CASE WHEN gs % 2 = 0 THEN 'credit' ELSE 'debit' END,
  CASE WHEN gs % 3 = 0 THEN 'salary' WHEN gs % 3 = 1 THEN 'groceries' ELSE 'transfer' END,
  0.95
FROM generate_series(1, 20) AS gs;

INSERT INTO bank_transactions (
  id, bank_account_id, user_id, transaction_date, description, amount,
  transaction_type, category, confidence_score
) VALUES
  ('bt_tools_b_01', 'ba_tools_b', 'user_tools_b', '2026-10-10', 'Harness txn B #1', 99.00, 'debit', 'transfer', 0.90),
  ('bt_tools_b_02', 'ba_tools_b', 'user_tools_b', '2026-10-11', 'Harness txn B #2', 50.00, 'credit', 'salary', 0.90);

-- -----------------------------------------------------------------------------
-- Watchlist
-- -----------------------------------------------------------------------------
INSERT INTO watchlist (user_id, security_id, note)
SELECT 'user_tools_a', s.id, 'A watches AAPL'
FROM securities s WHERE s.market = 'US' AND s.symbol = 'AAPL';

INSERT INTO watchlist (user_id, security_id, note)
SELECT 'user_tools_a', s.id, 'A watches VTI'
FROM securities s WHERE s.market = 'US' AND s.symbol = 'VTI';

INSERT INTO watchlist (user_id, security_id, note)
SELECT 'user_tools_b', s.id, 'B watches BONLY'
FROM securities s WHERE s.market = 'US' AND s.symbol = 'BONLY';
