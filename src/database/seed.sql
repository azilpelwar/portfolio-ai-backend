-- ============================================================================
-- Development/Testing Seed Data
-- ============================================================================
-- Run this AFTER schema.sql for local development and testing only
-- DO NOT run in production!
-- ============================================================================

-- WARNING: This will fail if data already exists (due to unique constraints)
-- To reset: DELETE FROM users WHERE user_id = 'user123';

-- ============================================================================
-- TEST USERS
-- ============================================================================

-- Create test user (use via API in production)
INSERT INTO users (user_id, first_name, last_name, email) VALUES 
    ('user123', 'Test', 'User', 'test@example.com')
ON CONFLICT (user_id) DO NOTHING;

-- ============================================================================
-- TEST PORTFOLIOS
-- ============================================================================

-- Create default portfolio for test user
INSERT INTO portfolios (user_id, name, description) VALUES 
    ('user123', 'My Portfolio', 'Default test portfolio')
ON CONFLICT DO NOTHING;

-- ============================================================================
-- SAMPLE HOLDINGS
-- ============================================================================

-- Get the portfolio ID for the test user
DO $$
DECLARE
    test_portfolio_id INTEGER;
BEGIN
    SELECT id INTO test_portfolio_id 
    FROM portfolios 
    WHERE user_id = 'user123' 
    LIMIT 1;
    
    -- Insert sample holdings only if portfolio exists
    IF test_portfolio_id IS NOT NULL THEN
        INSERT INTO holdings (
            user_id, portfolio_id, symbol, company_name, shares, average_price, 
            current_price, currency, broker_source, total_invested, current_value, pnl
        ) VALUES 
            ('user123', test_portfolio_id, 'AAPL', 'Apple Inc.', 10, 150.00, 180.00, 'USD', 'manual', 1500.00, 1800.00, 300.00),
            ('user123', test_portfolio_id, 'GOOGL', 'Alphabet Inc.', 5, 2800.00, 2900.00, 'USD', 'manual', 14000.00, 14500.00, 500.00),
            ('user123', test_portfolio_id, 'MSFT', 'Microsoft Corp.', 15, 250.00, 280.00, 'USD', 'manual', 3750.00, 4200.00, 450.00)
        ON CONFLICT (user_id, symbol, broker_source) DO NOTHING;
    END IF;
END $$;

-- ============================================================================
-- BANK EMAIL PATTERNS (Reference Data)
-- ============================================================================

-- Insert common Indian bank patterns for email transaction recognition
INSERT INTO bank_email_patterns (id, bank_name, country, sender_email, subject_pattern, transaction_type_indicators) VALUES
('pattern_hdfc', 'HDFC Bank', 'IND', 'alerts@hdfcbank.net', 'Alert.*?(?:credited|debited)', '{"credit": ["credited", "received", "deposit"], "debit": ["debited", "withdrawn", "payment", "deducted"]}'),
('pattern_icici', 'ICICI Bank', 'IND', 'emailstatement@icicibank.com', 'Transaction Alert', '{"credit": ["credited", "received"], "debit": ["debited", "paid"]}'),
('pattern_sbi', 'SBI', 'IND', 'sbicard@sbicard.com', 'Transaction on.*SBI', '{"credit": ["credit"], "debit": ["debit", "payment"]}'),
('pattern_axis', 'Axis Bank', 'IND', 'alerts.axisd@axisbank.com', 'Alert.*Axis Bank', '{"credit": ["credited"], "debit": ["debited"]}')
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- VERIFICATION
-- ============================================================================

-- Verify seed data
SELECT 'Seed data created successfully!' AS status;

-- Show what was created
SELECT 
    'User: ' || user_id || ' (' || email || ')' AS created_items
FROM users 
WHERE user_id = 'user123'
UNION ALL
SELECT 
    'Portfolio: ' || name || ' (ID: ' || id || ')'
FROM portfolios 
WHERE user_id = 'user123'
UNION ALL
SELECT 
    'Holding: ' || symbol || ' (' || shares || ' shares)'
FROM holdings 
WHERE user_id = 'user123';

