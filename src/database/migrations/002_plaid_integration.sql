-- Migration: 002_plaid_integration.sql
-- Purpose: Add support for Plaid integration with multi-account tracking
-- Author: Portfolio AI Team
-- Date: 2025-10-26

-- ============================================================================
-- PART 1: Create plaid_items Table
-- ============================================================================
-- This table stores each Plaid "Item" (institution connection)
-- One row per connected financial institution (TD Ameritrade, Schwab, etc.)

CREATE TABLE IF NOT EXISTS plaid_items (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  plaid_item_id VARCHAR(255) NOT NULL UNIQUE, -- Plaid's Item ID
  institution_name VARCHAR(255) NOT NULL, -- "TD Ameritrade", "Charles Schwab"
  institution_id VARCHAR(255), -- Plaid's institution ID
  access_token TEXT NOT NULL, -- Encrypted access token for Plaid API
  status VARCHAR(50) DEFAULT 'active', -- active, error, login_required
  error_code VARCHAR(100), -- Plaid error code if any
  last_sync TIMESTAMP, -- Last successful holdings sync
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for performance
CREATE INDEX idx_plaid_items_user_id ON plaid_items(user_id);
CREATE INDEX idx_plaid_items_status ON plaid_items(status);
CREATE INDEX idx_plaid_items_plaid_item_id ON plaid_items(plaid_item_id);

-- Comments for documentation
COMMENT ON TABLE plaid_items IS 'Stores Plaid Item connections - one row per financial institution';
COMMENT ON COLUMN plaid_items.plaid_item_id IS 'Unique Item ID from Plaid API';
COMMENT ON COLUMN plaid_items.access_token IS 'Encrypted access token for Plaid API calls';
COMMENT ON COLUMN plaid_items.status IS 'Connection status: active, error, login_required';
COMMENT ON COLUMN plaid_items.last_sync IS 'Timestamp of last successful holdings sync';

-- ============================================================================
-- PART 2: Create plaid_accounts Table
-- ============================================================================
-- This table stores individual accounts within each Plaid Item
-- Example: TD Ameritrade Item has 2 accounts (Brokerage, IRA)

CREATE TABLE IF NOT EXISTS plaid_accounts (
  id SERIAL PRIMARY KEY,
  plaid_item_id INTEGER NOT NULL REFERENCES plaid_items(id) ON DELETE CASCADE,
  plaid_account_id VARCHAR(255) NOT NULL UNIQUE, -- Plaid's Account ID
  account_name VARCHAR(255) NOT NULL, -- "Brokerage ****1234"
  account_type VARCHAR(100), -- brokerage, ira, 401k, etc.
  mask VARCHAR(10), -- Last 4 digits: "1234"
  currency VARCHAR(10) DEFAULT 'USD', -- USD, CAD, INR
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for performance
CREATE INDEX idx_plaid_accounts_item_id ON plaid_accounts(plaid_item_id);
CREATE INDEX idx_plaid_accounts_plaid_account_id ON plaid_accounts(plaid_account_id);
CREATE INDEX idx_plaid_accounts_is_active ON plaid_accounts(is_active);

-- Comments for documentation
COMMENT ON TABLE plaid_accounts IS 'Stores individual accounts within each Plaid Item';
COMMENT ON COLUMN plaid_accounts.plaid_account_id IS 'Unique Account ID from Plaid API';
COMMENT ON COLUMN plaid_accounts.account_type IS 'Type of account: brokerage, ira, 401k, etc.';
COMMENT ON COLUMN plaid_accounts.mask IS 'Last 4 digits of account number for display';

-- ============================================================================
-- PART 3: Modify holdings Table
-- ============================================================================
-- Add columns to support Plaid account tracking
-- Allow holdings to be linked to either Kite OR Plaid accounts

-- Add new columns
ALTER TABLE holdings 
ADD COLUMN IF NOT EXISTS plaid_account_id INTEGER REFERENCES plaid_accounts(id) ON DELETE CASCADE,
ADD COLUMN IF NOT EXISTS account_name VARCHAR(255),
ADD COLUMN IF NOT EXISTS institution_name VARCHAR(255);

-- Create index for Plaid account lookups
CREATE INDEX IF NOT EXISTS idx_holdings_plaid_account_id ON holdings(plaid_account_id);

-- Comments for new columns
COMMENT ON COLUMN holdings.plaid_account_id IS 'Links holding to Plaid account (NULL for Kite holdings)';
COMMENT ON COLUMN holdings.account_name IS 'Account name from Plaid (e.g., "Brokerage ****1234")';
COMMENT ON COLUMN holdings.institution_name IS 'Institution name from Plaid (e.g., "TD Ameritrade")';

-- ============================================================================
-- PART 4: Update Unique Constraint
-- ============================================================================
-- Allow same stock in different accounts
-- Old constraint: user can't have duplicate symbols
-- New constraint: user can't have duplicate symbols IN THE SAME ACCOUNT

-- Drop old constraint if it exists
ALTER TABLE holdings DROP CONSTRAINT IF EXISTS holdings_user_id_symbol_key;
ALTER TABLE holdings DROP CONSTRAINT IF EXISTS unique_user_symbol;

-- Add new constraint: unique symbol per account (for Plaid) OR per user (for Kite)
-- For Plaid holdings: user_id + symbol + plaid_account_id must be unique
-- For Kite holdings: user_id + symbol + broker_source must be unique
CREATE UNIQUE INDEX IF NOT EXISTS idx_holdings_unique_plaid 
ON holdings (user_id, symbol, plaid_account_id) 
WHERE plaid_account_id IS NOT NULL AND broker_source = 'plaid';

CREATE UNIQUE INDEX IF NOT EXISTS idx_holdings_unique_kite 
ON holdings (user_id, symbol, broker_source) 
WHERE plaid_account_id IS NULL AND broker_source = 'kite';

-- ============================================================================
-- PART 5: Add Triggers for updated_at
-- ============================================================================

-- Trigger function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply trigger to plaid_items
DROP TRIGGER IF EXISTS update_plaid_items_updated_at ON plaid_items;
CREATE TRIGGER update_plaid_items_updated_at
    BEFORE UPDATE ON plaid_items
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Apply trigger to plaid_accounts
DROP TRIGGER IF EXISTS update_plaid_accounts_updated_at ON plaid_accounts;
CREATE TRIGGER update_plaid_accounts_updated_at
    BEFORE UPDATE ON plaid_accounts
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- ============================================================================
-- PART 6: Sample Data for Testing (Optional - Comment out for production)
-- ============================================================================

-- Uncomment below to insert test data for development

/*
-- Insert test Plaid item
INSERT INTO plaid_items (user_id, plaid_item_id, institution_name, institution_id, access_token, status)
VALUES (1, 'item-sandbox-test-123', 'Plaid Sandbox', 'ins_109508', 'access-sandbox-test-token', 'active')
ON CONFLICT (plaid_item_id) DO NOTHING;

-- Insert test Plaid accounts
INSERT INTO plaid_accounts (plaid_item_id, plaid_account_id, account_name, account_type, mask, currency)
VALUES 
  ((SELECT id FROM plaid_items WHERE plaid_item_id = 'item-sandbox-test-123'), 
   'account-sandbox-brokerage', 'Plaid Checking', 'brokerage', '0000', 'USD'),
  ((SELECT id FROM plaid_items WHERE plaid_item_id = 'item-sandbox-test-123'), 
   'account-sandbox-ira', 'Plaid Savings', 'ira', '1111', 'USD')
ON CONFLICT (plaid_account_id) DO NOTHING;
*/

-- ============================================================================
-- PART 7: Verification Queries
-- ============================================================================

-- Verify plaid_items table
SELECT 
  'plaid_items table exists' AS check_name,
  COUNT(*) AS column_count
FROM information_schema.columns 
WHERE table_name = 'plaid_items';

-- Verify plaid_accounts table
SELECT 
  'plaid_accounts table exists' AS check_name,
  COUNT(*) AS column_count
FROM information_schema.columns 
WHERE table_name = 'plaid_accounts';

-- Verify holdings table modifications
SELECT 
  'holdings plaid columns exist' AS check_name,
  COUNT(*) AS plaid_column_count
FROM information_schema.columns 
WHERE table_name = 'holdings' 
  AND column_name IN ('plaid_account_id', 'account_name', 'institution_name');

-- Verify indexes
SELECT 
  'Required indexes exist' AS check_name,
  COUNT(*) AS index_count
FROM pg_indexes 
WHERE tablename IN ('plaid_items', 'plaid_accounts', 'holdings')
  AND indexname LIKE '%plaid%';

-- ============================================================================
-- Migration Complete!
-- ============================================================================

-- Summary of changes:
-- ✅ Created plaid_items table for institution connections
-- ✅ Created plaid_accounts table for individual accounts
-- ✅ Modified holdings table to support Plaid account tracking
-- ✅ Updated unique constraints to allow same stock in different accounts
-- ✅ Added indexes for performance
-- ✅ Added triggers for timestamp management
-- ✅ Backward compatible with existing Kite holdings

-- To verify migration success, run:
-- \dt plaid_*
-- \d holdings
-- \di *plaid*
