-- ============================================================================
-- Portfolio AI Backend - PostgreSQL Schema
-- ============================================================================
-- Database schema for portfolio management system
-- Supports users, portfolios, holdings, broker connections, and sessions
-- ============================================================================

-- ============================================================================
-- DATABASE SETUP INSTRUCTIONS
-- ============================================================================
-- 
-- This schema file assumes you're connected to the 'portfolio_ai' database.
--
-- SETUP OPTIONS:
--
-- Option 1: If database doesn't exist yet, run these commands first:
--   psql -U postgres -c "CREATE DATABASE portfolio_ai;"
--   psql -U postgres -d portfolio_ai -f src/database/schema.sql
--
-- Option 2: Use setup.sql to create database automatically:
--   psql -U postgres -f src/database/setup.sql
--   psql -U postgres -d portfolio_ai -f src/database/schema.sql
--
-- Option 3: Using this file directly (will try to create database):
--   Uncomment the lines below if running from default postgres database
--
-- ============================================================================

-- Uncomment these lines if you want to create the database from this file:
-- CREATE DATABASE portfolio_ai;
-- \c portfolio_ai

-- If already connected to portfolio_ai database, continue below...

-- ============================================================================
-- DROP TABLES (for clean migration)
-- ============================================================================

DROP TABLE IF EXISTS bank_transactions CASCADE;
DROP TABLE IF EXISTS bank_accounts CASCADE;
DROP TABLE IF EXISTS gmail_connections CASCADE;
DROP TABLE IF EXISTS bank_email_patterns CASCADE;
DROP TABLE IF EXISTS broker_connections CASCADE;
DROP TABLE IF EXISTS holdings CASCADE;
DROP TABLE IF EXISTS portfolios CASCADE;
DROP TABLE IF EXISTS plaid_accounts CASCADE;
DROP TABLE IF EXISTS plaid_items CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- ============================================================================
-- TABLES
-- ============================================================================

-- Users table (integrated with Clerk)
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) UNIQUE NOT NULL,  -- Clerk user ID
    first_name VARCHAR(255),
    last_name VARCHAR(255),
    email VARCHAR(255) UNIQUE NOT NULL,
    picture_url TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Portfolios table (future: support multiple portfolios per user)
CREATE TABLE portfolios (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL DEFAULT 'My Portfolio',
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Plaid Items table (institution connections)
-- A Plaid Item represents one connection to a financial institution
-- Example: User connects to TD Ameritrade = 1 Plaid Item
CREATE TABLE plaid_items (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    plaid_item_id VARCHAR(255) NOT NULL UNIQUE,  -- Plaid's Item ID
    institution_name VARCHAR(255) NOT NULL,  -- "TD Ameritrade", "Charles Schwab"
    institution_id VARCHAR(255),  -- Plaid's institution ID
    access_token TEXT NOT NULL,  -- Encrypted access token for Plaid API
    status VARCHAR(50) DEFAULT 'active',  -- active, error, login_required
    error_code VARCHAR(100),  -- Plaid error code if any
    last_sync TIMESTAMP,  -- Last successful holdings sync
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Plaid Accounts table (individual accounts within each Plaid Item)
-- Example: TD Ameritrade Item has 2 accounts (Brokerage, IRA)
-- NOTE: Must be created before holdings table due to foreign key reference
CREATE TABLE plaid_accounts (
    id SERIAL PRIMARY KEY,
    plaid_item_id INTEGER NOT NULL REFERENCES plaid_items(id) ON DELETE CASCADE,
    plaid_account_id VARCHAR(255) NOT NULL UNIQUE,  -- Plaid's Account ID
    account_name VARCHAR(255) NOT NULL,  -- "Brokerage ****1234"
    account_type VARCHAR(100),  -- brokerage, ira, 401k, etc.
    mask VARCHAR(10),  -- Last 4 digits: "1234"
    currency VARCHAR(10) DEFAULT 'USD',  -- USD, CAD, INR
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Holdings table (current portfolio holdings)
CREATE TABLE holdings (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    portfolio_id INTEGER REFERENCES portfolios(id) ON DELETE CASCADE,
    
    -- Stock information
    symbol VARCHAR(50) NOT NULL,
    company_name VARCHAR(255),
    shares DECIMAL(18, 8) NOT NULL,
    
    -- Pricing
    average_price DECIMAL(18, 2) NOT NULL,
    current_price DECIMAL(18, 2),
    currency VARCHAR(3) NOT NULL,  -- USD, CAD, INR
    
    -- Transaction details
    purchase_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    -- Broker information
    broker_source VARCHAR(50),  -- 'manual', 'kite', 'questrade', 'plaid', etc.
    broker_account_id VARCHAR(255),
    instrument_token VARCHAR(255),
    isin VARCHAR(50),
    exchange VARCHAR(50),
    product VARCHAR(50),
    
    -- Plaid integration (for Plaid-synced holdings)
    plaid_account_id INTEGER REFERENCES plaid_accounts(id) ON DELETE CASCADE,
    account_name VARCHAR(255),  -- Account name from Plaid (e.g., "Brokerage ****1234")
    institution_name VARCHAR(255),  -- Institution name from Plaid (e.g., "TD Ameritrade")
    
    -- Calculated fields (stored for performance)
    total_invested DECIMAL(18, 2),
    current_value DECIMAL(18, 2),
    pnl DECIMAL(18, 2),
    day_change DECIMAL(18, 2),
    day_change_percent DECIMAL(10, 4),
    
    -- Metadata
    notes TEXT,
    tags TEXT[],  -- Array of tags
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Broker connections table
CREATE TABLE broker_connections (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    broker_type VARCHAR(50) NOT NULL,  -- 'kite', 'questrade', 'wealthsimple'
    
    -- Connection status
    connected BOOLEAN DEFAULT FALSE,
    connected_at TIMESTAMP,
    disconnected_at TIMESTAMP,
    last_sync_at TIMESTAMP,
    
    -- Broker credentials (encrypted)
    access_token_encrypted TEXT,
    refresh_token_encrypted TEXT,
    
    -- Broker user info
    broker_user_id VARCHAR(255),
    broker_user_name VARCHAR(255),
    broker_email VARCHAR(255),
    
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    UNIQUE(user_id, broker_type)
);

-- Bank Accounts table (for email-based and other bank integrations)
CREATE TABLE bank_accounts (
    id VARCHAR(50) PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    bank_name VARCHAR(255) NOT NULL,
    account_type VARCHAR(50) NOT NULL,  -- 'checking', 'savings', 'credit_card'
    account_number_last4 VARCHAR(4),  -- Last 4 digits for display
    currency VARCHAR(3) NOT NULL,  -- USD, CAD, INR
    current_balance DECIMAL(15, 2),
    source VARCHAR(50) NOT NULL,  -- 'email', 'plaid', 'manual'
    source_metadata JSONB,  -- Gmail label ID, Plaid account ID, etc.
    is_active BOOLEAN DEFAULT true,
    last_synced TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Bank Transactions table
CREATE TABLE bank_transactions (
    id VARCHAR(50) PRIMARY KEY,
    bank_account_id VARCHAR(50) NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
    user_id VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    transaction_date DATE NOT NULL,
    description TEXT,
    amount DECIMAL(15, 2) NOT NULL,
    transaction_type VARCHAR(20) NOT NULL,  -- 'credit', 'debit'
    category VARCHAR(100),  -- 'groceries', 'salary', 'transfer', etc.
    balance_after DECIMAL(15, 2),
    source_email_id VARCHAR(255),  -- Gmail message ID
    raw_text TEXT,  -- Original email text for debugging
    confidence_score DECIMAL(3, 2),  -- AI extraction confidence (0.00-1.00)
    is_duplicate BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Gmail Connections table (for Gmail OAuth integration)
CREATE TABLE gmail_connections (
    id VARCHAR(255) PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
    email_address VARCHAR(255) NOT NULL,
    access_token TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    token_expiry TIMESTAMP NOT NULL,
    is_active BOOLEAN DEFAULT true,
    last_sync TIMESTAMP,
    sync_status VARCHAR(50),  -- 'active', 'error', 'revoked'
    error_message TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Bank Email Patterns table (for different bank email formats)
CREATE TABLE bank_email_patterns (
    id VARCHAR(255) PRIMARY KEY,
    bank_name VARCHAR(255) NOT NULL,
    country VARCHAR(3) NOT NULL,  -- ISO country code
    sender_email VARCHAR(255) NOT NULL,
    subject_pattern VARCHAR(500),  -- Regex pattern for subject
    date_pattern VARCHAR(500),  -- Regex for date extraction
    amount_pattern VARCHAR(500),  -- Regex for amount extraction
    balance_pattern VARCHAR(500),  -- Regex for balance extraction
    transaction_type_indicators JSONB,  -- {"credit": ["credited", "received"], "debit": ["debited", "withdrawn"]}
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================================
-- INDEXES FOR PERFORMANCE
-- ============================================================================

CREATE INDEX idx_holdings_user_id ON holdings(user_id);
CREATE INDEX idx_holdings_symbol ON holdings(symbol);
CREATE INDEX idx_holdings_currency ON holdings(currency);
CREATE INDEX idx_holdings_portfolio_id ON holdings(portfolio_id);
CREATE INDEX idx_holdings_plaid_account_id ON holdings(plaid_account_id);
CREATE INDEX idx_broker_connections_user_id ON broker_connections(user_id);
CREATE INDEX idx_broker_connections_broker_type ON broker_connections(broker_type);
CREATE INDEX idx_portfolios_user_id ON portfolios(user_id);
CREATE INDEX idx_plaid_items_user_id ON plaid_items(user_id);
CREATE INDEX idx_plaid_items_status ON plaid_items(status);
CREATE INDEX idx_plaid_items_plaid_item_id ON plaid_items(plaid_item_id);
CREATE INDEX idx_plaid_accounts_item_id ON plaid_accounts(plaid_item_id);
CREATE INDEX idx_plaid_accounts_plaid_account_id ON plaid_accounts(plaid_account_id);
CREATE INDEX idx_plaid_accounts_is_active ON plaid_accounts(is_active);
CREATE INDEX idx_bank_accounts_user ON bank_accounts(user_id);
CREATE INDEX idx_bank_accounts_source ON bank_accounts(user_id, source);
CREATE INDEX idx_transactions_account ON bank_transactions(bank_account_id, transaction_date DESC);
CREATE INDEX idx_transactions_user ON bank_transactions(user_id, transaction_date DESC);
CREATE INDEX idx_transactions_email ON bank_transactions(source_email_id);
CREATE INDEX idx_gmail_user ON gmail_connections(user_id);
CREATE INDEX idx_patterns_bank ON bank_email_patterns(bank_name, country);

-- ============================================================================
-- TRIGGERS FOR UPDATED_AT TIMESTAMPS
-- ============================================================================

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Triggers for each table
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_portfolios_updated_at BEFORE UPDATE ON portfolios
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_holdings_updated_at BEFORE UPDATE ON holdings
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_broker_connections_updated_at BEFORE UPDATE ON broker_connections
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_plaid_items_updated_at BEFORE UPDATE ON plaid_items
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_plaid_accounts_updated_at BEFORE UPDATE ON plaid_accounts
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_bank_accounts_updated_at BEFORE UPDATE ON bank_accounts
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_bank_transactions_updated_at BEFORE UPDATE ON bank_transactions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_gmail_connections_updated_at BEFORE UPDATE ON gmail_connections
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_bank_email_patterns_updated_at BEFORE UPDATE ON bank_email_patterns
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================================
-- UNIQUE CONSTRAINTS
-- ============================================================================

-- IMPORTANT: Drop any old constraints that might prevent multi-account holdings
-- The old constraint 'holdings_user_id_symbol_broker_source_key' doesn't include
-- plaid_account_id, which prevents the same symbol from appearing in different
-- Plaid accounts (e.g., AAPL in both IRA and 401k accounts).
ALTER TABLE holdings DROP CONSTRAINT IF EXISTS holdings_user_id_symbol_broker_source_key;
ALTER TABLE holdings DROP CONSTRAINT IF EXISTS holdings_user_id_symbol_key;
ALTER TABLE holdings DROP CONSTRAINT IF EXISTS unique_user_symbol;

-- Holdings: Allow same stock in different accounts
-- For Plaid holdings: user_id + symbol + plaid_account_id + broker_source must be unique
--   This allows the same symbol (e.g., AAPL) in different Plaid accounts
--   But prevents duplicates within the same account
-- For Manual/Kite holdings: user_id + symbol + broker_source must be unique
--   This prevents duplicate symbols from the same broker source
CREATE UNIQUE INDEX idx_holdings_unique_plaid 
ON holdings (user_id, symbol, plaid_account_id, broker_source) 
WHERE plaid_account_id IS NOT NULL AND broker_source = 'plaid';

CREATE UNIQUE INDEX idx_holdings_unique_manual 
ON holdings (user_id, symbol, broker_source) 
WHERE plaid_account_id IS NULL;

-- ============================================================================
-- SCHEMA COMPLETE - No sample data included
-- For development/testing data, run src/database/seed.sql separately
-- ============================================================================

-- ============================================================================
-- VIEWS FOR COMMON QUERIES
-- ============================================================================

-- Portfolio summary view
CREATE OR REPLACE VIEW portfolio_summary AS
SELECT 
    h.user_id,
    h.portfolio_id,
    p.name AS portfolio_name,
    h.currency,
    COUNT(*) AS total_holdings,
    SUM(h.shares) AS total_shares,
    SUM(h.total_invested) AS total_invested,
    SUM(h.current_value) AS total_value,
    SUM(h.pnl) AS total_pnl,
    CASE 
        WHEN SUM(h.total_invested) > 0 
        THEN (SUM(h.pnl) / SUM(h.total_invested) * 100)
        ELSE 0 
    END AS pnl_percentage
FROM holdings h
LEFT JOIN portfolios p ON h.portfolio_id = p.id
WHERE h.shares > 0
GROUP BY h.user_id, h.portfolio_id, p.name, h.currency;

-- User holdings with portfolio details
CREATE OR REPLACE VIEW user_holdings_detail AS
SELECT 
    h.id,
    h.user_id,
    h.portfolio_id,
    p.name AS portfolio_name,
    h.symbol,
    h.company_name,
    h.shares,
    h.average_price,
    h.current_price,
    h.currency,
    h.total_invested,
    h.current_value,
    h.pnl,
    CASE 
        WHEN h.total_invested > 0 
        THEN (h.pnl / h.total_invested * 100)
        ELSE 0 
    END AS pnl_percentage,
    h.broker_source,
    h.exchange,
    h.notes,
    h.tags,
    h.created_at,
    h.updated_at
FROM holdings h
LEFT JOIN portfolios p ON h.portfolio_id = p.id
WHERE h.shares > 0;

-- ============================================================================
-- HELPER FUNCTIONS
-- ============================================================================

-- Function to calculate portfolio summary for a user
CREATE OR REPLACE FUNCTION get_portfolio_summary(p_user_id VARCHAR)
RETURNS TABLE (
    currency VARCHAR,
    total_holdings BIGINT,
    total_invested NUMERIC,
    total_value NUMERIC,
    total_pnl NUMERIC,
    pnl_percentage NUMERIC
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        h.currency,
        COUNT(*)::BIGINT AS total_holdings,
        SUM(h.total_invested) AS total_invested,
        SUM(h.current_value) AS total_value,
        SUM(h.pnl) AS total_pnl,
        CASE 
            WHEN SUM(h.total_invested) > 0 
            THEN (SUM(h.pnl) / SUM(h.total_invested) * 100)
            ELSE 0 
        END AS pnl_percentage
    FROM holdings h
    WHERE h.user_id = p_user_id AND h.shares > 0
    GROUP BY h.currency;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- COMMENTS FOR DOCUMENTATION
-- ============================================================================

COMMENT ON TABLE users IS 'User accounts - integrated with Clerk authentication';
COMMENT ON TABLE portfolios IS 'User portfolios - supports multiple portfolios per user';
COMMENT ON TABLE holdings IS 'Current stock holdings in portfolios';
COMMENT ON TABLE broker_connections IS 'Connected broker accounts (Kite, Questrade, etc.)';
COMMENT ON TABLE plaid_items IS 'Stores Plaid Item connections - one row per financial institution';
COMMENT ON TABLE plaid_accounts IS 'Stores individual accounts within each Plaid Item';
COMMENT ON TABLE bank_accounts IS 'Bank accounts from email integration, Plaid, or manual entry';
COMMENT ON TABLE bank_transactions IS 'Bank transactions extracted from emails or other sources';
COMMENT ON TABLE gmail_connections IS 'Gmail OAuth connections for email-based transaction tracking';
COMMENT ON TABLE bank_email_patterns IS 'Email patterns for recognizing bank transaction emails';

COMMENT ON COLUMN holdings.total_invested IS 'Total amount invested (shares * average_price)';
COMMENT ON COLUMN holdings.current_value IS 'Current value of holding (shares * current_price)';
COMMENT ON COLUMN holdings.pnl IS 'Profit/Loss (current_value - total_invested)';
COMMENT ON COLUMN holdings.plaid_account_id IS 'Links holding to Plaid account (NULL for Kite holdings)';
COMMENT ON COLUMN holdings.account_name IS 'Account name from Plaid (e.g., "Brokerage ****1234")';
COMMENT ON COLUMN holdings.institution_name IS 'Institution name from Plaid (e.g., "TD Ameritrade")';
COMMENT ON COLUMN broker_connections.access_token_encrypted IS 'Encrypted OAuth access token';
COMMENT ON COLUMN broker_connections.refresh_token_encrypted IS 'Encrypted OAuth refresh token';
COMMENT ON COLUMN plaid_items.plaid_item_id IS 'Unique Item ID from Plaid API';
COMMENT ON COLUMN plaid_items.access_token IS 'Encrypted access token for Plaid API calls';
COMMENT ON COLUMN plaid_items.status IS 'Connection status: active, error, login_required';
COMMENT ON COLUMN plaid_items.last_sync IS 'Timestamp of last successful holdings sync';
COMMENT ON COLUMN plaid_accounts.plaid_account_id IS 'Unique Account ID from Plaid API';
COMMENT ON COLUMN plaid_accounts.account_type IS 'Type of account: brokerage, ira, 401k, etc.';
COMMENT ON COLUMN plaid_accounts.mask IS 'Last 4 digits of account number for display';
COMMENT ON COLUMN bank_accounts.source IS 'Source of account: email (Gmail), plaid, or manual';
COMMENT ON COLUMN bank_accounts.source_metadata IS 'JSON metadata: Gmail label ID, Plaid account ID, etc.';
COMMENT ON COLUMN bank_transactions.source_email_id IS 'Gmail message ID for deduplication';
COMMENT ON COLUMN bank_transactions.confidence_score IS 'AI extraction confidence (0.00-1.00)';
COMMENT ON COLUMN bank_transactions.transaction_type IS 'Type: credit (money received) or debit (money spent)';
COMMENT ON COLUMN gmail_connections.sync_status IS 'Connection status: active, error, revoked';
COMMENT ON COLUMN gmail_connections.token_expiry IS 'Access token expiration timestamp';

-- ============================================================================
-- MIGRATION COMPLETE
-- ============================================================================

SELECT 'Database schema created successfully!' AS status;

