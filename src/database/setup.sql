-- ============================================================================
-- Database Setup Script
-- ============================================================================
-- Run this FIRST to create the database
-- Then run schema.sql
-- ============================================================================

-- Create the database
-- Note: You may see an error if database already exists - this is safe to ignore
CREATE DATABASE portfolio_ai
    WITH 
    ENCODING = 'UTF8'
    TEMPLATE = template0;

-- If running via psql, connect to the new database
-- (Comment out if using a GUI client)
\c portfolio_ai

-- Verify database is ready
SELECT current_database() AS connected_to, 
       'Database is ready! Next step: Run schema.sql' AS next_step;

