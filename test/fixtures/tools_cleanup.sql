-- =============================================================================
-- M2 tool-harness cleanup (fake data only). Deletes ONLY harness-owned rows.
-- Never touches real tickers or other suites' fixtures.
-- Invoked by cleanupToolsDb() / closeToolsDb() in test/tools/harness.ts.
-- =============================================================================

DELETE FROM watchlist
 WHERE user_id IN ('user_tools_a', 'user_tools_b');

DELETE FROM bank_transactions
 WHERE user_id IN ('user_tools_a', 'user_tools_b')
    OR id LIKE 'bt_tools_a_%'
    OR id LIKE 'bt_tools_b_%';

DELETE FROM bank_accounts
 WHERE user_id IN ('user_tools_a', 'user_tools_b')
    OR id IN ('ba_tools_a', 'ba_tools_b');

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

-- Harness securities only (T*-prefixed / BONLY). Never delete real tickers.
-- Also drop any tools_seed-sourced prices (covers orphaned rows from older seeds).
DELETE FROM security_prices
 WHERE source = 'tools_seed'
    OR security_id IN (
   SELECT id FROM securities
    WHERE symbol IN (
      'TAAPL', 'TSHOP', 'TINFY', 'TVTI', 'TINEUNC',
      'TFLAT', 'TNOPRICE', 'BONLY'
    )
 );

DELETE FROM securities
 WHERE symbol IN (
   'TAAPL', 'TSHOP', 'TINFY', 'TVTI', 'TINEUNC',
   'TFLAT', 'TNOPRICE', 'BONLY'
 );

DELETE FROM fx_rates
 WHERE source = 'tools_seed';
