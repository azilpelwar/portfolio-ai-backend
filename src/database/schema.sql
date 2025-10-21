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

DROP TABLE IF EXISTS user_sessions CASCADE;
DROP TABLE IF EXISTS broker_connections CASCADE;
DROP TABLE IF EXISTS holdings CASCADE;
DROP TABLE IF EXISTS portfolios CASCADE;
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
    broker_source VARCHAR(50),  -- 'manual', 'kite', 'questrade', etc.
    broker_account_id VARCHAR(255),
    instrument_token VARCHAR(255),
    isin VARCHAR(50),
    exchange VARCHAR(50),
    product VARCHAR(50),
    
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
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    UNIQUE(user_id, symbol, broker_source)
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

-- User sessions table (for future Clerk integration)
CREATE TABLE user_sessions (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    session_token TEXT UNIQUE NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_activity_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================================
-- INDEXES FOR PERFORMANCE
-- ============================================================================

CREATE INDEX idx_holdings_user_id ON holdings(user_id);
CREATE INDEX idx_holdings_symbol ON holdings(symbol);
CREATE INDEX idx_holdings_currency ON holdings(currency);
CREATE INDEX idx_holdings_portfolio_id ON holdings(portfolio_id);
CREATE INDEX idx_broker_connections_user_id ON broker_connections(user_id);
CREATE INDEX idx_broker_connections_broker_type ON broker_connections(broker_type);
CREATE INDEX idx_portfolios_user_id ON portfolios(user_id);
CREATE INDEX idx_sessions_user_id ON user_sessions(user_id);
CREATE INDEX idx_sessions_token ON user_sessions(session_token);
CREATE INDEX idx_sessions_expires_at ON user_sessions(expires_at);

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

COMMENT ON TABLE users IS 'User accounts - will integrate with Clerk authentication';
COMMENT ON TABLE portfolios IS 'User portfolios - supports multiple portfolios per user';
COMMENT ON TABLE holdings IS 'Current stock holdings in portfolios';
COMMENT ON TABLE broker_connections IS 'Connected broker accounts (Kite, Questrade, etc.)';
COMMENT ON TABLE user_sessions IS 'User session management for Clerk integration';

COMMENT ON COLUMN holdings.total_invested IS 'Total amount invested (shares * average_price)';
COMMENT ON COLUMN holdings.current_value IS 'Current value of holding (shares * current_price)';
COMMENT ON COLUMN holdings.pnl IS 'Profit/Loss (current_value - total_invested)';
COMMENT ON COLUMN broker_connections.access_token_encrypted IS 'Encrypted OAuth access token';
COMMENT ON COLUMN broker_connections.refresh_token_encrypted IS 'Encrypted OAuth refresh token';

-- ============================================================================
-- MIGRATION COMPLETE
-- ============================================================================

SELECT 'Database schema created successfully!' AS status;

