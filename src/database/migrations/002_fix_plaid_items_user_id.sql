-- Migration: 002_fix_plaid_items_user_id.sql
-- Purpose: Fix plaid_items.user_id column type from INTEGER to VARCHAR(255)
-- Author: Portfolio AI Team
-- Date: 2025-01-28
-- 
-- This migration fixes the user_id column type in plaid_items table
-- to match the rest of the schema which uses VARCHAR(255) for Clerk user IDs
--
-- IMPORTANT: This migration assumes the plaid_items table is empty or can be safely dropped.
-- If you have existing data, you'll need to manually preserve it before running this.

DO $$
DECLARE
  row_count INTEGER;
  has_wrong_type BOOLEAN;
BEGIN
  -- Check if table exists and has INTEGER user_id
  SELECT EXISTS (
    SELECT 1 
    FROM information_schema.columns 
    WHERE table_name = 'plaid_items' 
    AND column_name = 'user_id' 
    AND data_type = 'integer'
  ) INTO has_wrong_type;
  
  IF has_wrong_type THEN
    -- Check if table has any data
    SELECT COUNT(*) INTO row_count FROM plaid_items;
    
    IF row_count > 0 THEN
      RAISE EXCEPTION 'plaid_items table has % rows. Please backup data before running this migration.', row_count;
    END IF;
    
    -- Drop the table with wrong schema (safe because it's empty)
    -- This will also drop dependent tables (plaid_accounts) and cascade to holdings
    DROP TABLE IF EXISTS plaid_items CASCADE;
    
    RAISE NOTICE 'Dropped plaid_items table with incorrect schema';
    RAISE NOTICE 'Please run 002_plaid_integration.sql to recreate the table with correct schema';
  ELSE
    RAISE NOTICE 'plaid_items.user_id is already VARCHAR(255) or table does not exist';
  END IF;
END $$;

