-- =============================================================================
-- Migration 004: constrain securities.sector_override to the 11 GICS sectors
-- (or NULL). CHECK (not FK): sector_map.sector is not unique.
--
-- Safe for a live DB: ADD CONSTRAINT … NOT VALID, then VALIDATE CONSTRAINT.
-- Re-runnable in CI (guarded by pg_constraint existence).
--
-- Manual rollback (dev only, after Ankur approval):
--   ALTER TABLE securities DROP CONSTRAINT IF EXISTS chk_securities_sector_override;
-- =============================================================================

BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_securities_sector_override'
    ) THEN
        ALTER TABLE securities
            ADD CONSTRAINT chk_securities_sector_override
            CHECK (
                sector_override IS NULL
                OR sector_override IN (
                    'Information Technology',
                    'Health Care',
                    'Financials',
                    'Consumer Discretionary',
                    'Consumer Staples',
                    'Industrials',
                    'Energy',
                    'Materials',
                    'Utilities',
                    'Real Estate',
                    'Communication Services'
                )
            ) NOT VALID;
    END IF;
END $$;

-- Idempotent: succeeds when the constraint is already validated.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_securities_sector_override'
    ) THEN
        ALTER TABLE securities VALIDATE CONSTRAINT chk_securities_sector_override;
    END IF;
END $$;

COMMIT;
