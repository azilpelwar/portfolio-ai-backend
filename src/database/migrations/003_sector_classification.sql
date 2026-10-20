-- =============================================================================
-- Migration 003: sector classification columns on securities, sector_map seed,
-- and effective_sector(security_id) helper.
--
-- Purpose: store exchange-published sector/industry labels mapped to the 11
-- standard GICS sectors; support Ankur overrides; feed M2 allocation tools.
--
-- Seed policy: only unambiguous raw_label → sector mappings. Ambiguous labels
-- (e.g. NSE Services/Diversified, Nasdaq Miscellaneous) are left unmapped and
-- listed in the PR for Ankur.
--
-- Effective sector (#14): COALESCE(asset_type_override, asset_type) IN
-- (ETF, FUND) → 'ETF / Fund' (always, before sector_override); else
-- sector_override → sector → Unclassified.
--
-- Manual rollback (dev only, after Ankur approval):
--   DROP FUNCTION IF EXISTS effective_sector(INTEGER);
--   DROP TABLE IF EXISTS sector_map;
--   ALTER TABLE securities
--     DROP COLUMN IF EXISTS asset_type_override,
--     DROP COLUMN IF EXISTS sector_override,
--     DROP COLUMN IF EXISTS classified_at,
--     DROP COLUMN IF EXISTS classification_source,
--     DROP COLUMN IF EXISTS country,
--     DROP COLUMN IF EXISTS asset_type,
--     DROP COLUMN IF EXISTS industry,
--     DROP COLUMN IF EXISTS sector;
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- securities: classification columns (no other research columns)
-- -----------------------------------------------------------------------------
ALTER TABLE securities
    ADD COLUMN IF NOT EXISTS sector TEXT,
    ADD COLUMN IF NOT EXISTS industry TEXT,
    ADD COLUMN IF NOT EXISTS asset_type VARCHAR(10),
    ADD COLUMN IF NOT EXISTS asset_type_override VARCHAR(10),
    ADD COLUMN IF NOT EXISTS country VARCHAR(2),
    ADD COLUMN IF NOT EXISTS classification_source VARCHAR(80),
    ADD COLUMN IF NOT EXISTS classified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS sector_override TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_securities_asset_type'
    ) THEN
        ALTER TABLE securities
            ADD CONSTRAINT chk_securities_asset_type
            CHECK (asset_type IS NULL OR asset_type IN ('EQUITY', 'ETF', 'FUND', 'OTHER'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_securities_asset_type_override'
    ) THEN
        ALTER TABLE securities
            ADD CONSTRAINT chk_securities_asset_type_override
            CHECK (
                asset_type_override IS NULL
                OR asset_type_override IN ('EQUITY', 'ETF', 'FUND', 'OTHER')
            );
    END IF;

    -- sector_override: the 11 GICS sectors only (NULL allowed).
    -- CHECK (not FK): sector_map.sector is not unique (many raw_label → same sector),
    -- so an FK to sector_map(sector) cannot be added without a separate catalog table.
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
            );
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- sector_map: per-source raw label → standard sector (or Unclassified)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sector_map (
    source      VARCHAR(40) NOT NULL,
    raw_label   TEXT NOT NULL,
    sector      TEXT NOT NULL,
    PRIMARY KEY (source, raw_label)
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_sector_map_sector'
    ) THEN
        ALTER TABLE sector_map
            ADD CONSTRAINT chk_sector_map_sector
            CHECK (sector IN (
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
                'Communication Services',
                'Unclassified'
            ));
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- Seeds: unambiguous mappings only (ON CONFLICT DO NOTHING)
-- Sources: nse (Industry column), tmx (Sector column), nasdaq (Sector column)
-- -----------------------------------------------------------------------------

-- NSE Nifty Total Market "Industry" → 11 standard sectors
INSERT INTO sector_map (source, raw_label, sector) VALUES
    ('nse', 'Information Technology', 'Information Technology'),
    ('nse', 'Healthcare', 'Health Care'),
    ('nse', 'Financial Services', 'Financials'),
    ('nse', 'Automobile and Auto Components', 'Consumer Discretionary'),
    ('nse', 'Consumer Durables', 'Consumer Discretionary'),
    ('nse', 'Fast Moving Consumer Goods', 'Consumer Staples'),
    ('nse', 'Capital Goods', 'Industrials'),
    ('nse', 'Construction', 'Industrials'),
    ('nse', 'Oil Gas & Consumable Fuels', 'Energy'),
    ('nse', 'Chemicals', 'Materials'),
    ('nse', 'Construction Materials', 'Materials'),
    ('nse', 'Metals & Mining', 'Materials'),
    ('nse', 'Forest Materials', 'Materials'),
    ('nse', 'Power', 'Utilities'),
    ('nse', 'Utilities', 'Utilities'),
    ('nse', 'Realty', 'Real Estate'),
    ('nse', 'Telecommunication', 'Communication Services'),
    ('nse', 'Media Entertainment & Publication', 'Communication Services')
ON CONFLICT (source, raw_label) DO NOTHING;

-- TMX listed-company directory "Sector" — GICS-style labels used in directory exports
INSERT INTO sector_map (source, raw_label, sector) VALUES
    ('tmx', 'Information Technology', 'Information Technology'),
    ('tmx', 'Health Care', 'Health Care'),
    ('tmx', 'Financials', 'Financials'),
    ('tmx', 'Consumer Discretionary', 'Consumer Discretionary'),
    ('tmx', 'Consumer Staples', 'Consumer Staples'),
    ('tmx', 'Industrials', 'Industrials'),
    ('tmx', 'Energy', 'Energy'),
    ('tmx', 'Materials', 'Materials'),
    ('tmx', 'Utilities', 'Utilities'),
    ('tmx', 'Real Estate', 'Real Estate'),
    ('tmx', 'Communication Services', 'Communication Services')
ON CONFLICT (source, raw_label) DO NOTHING;

-- Nasdaq stock screener CSV "Sector" (verified 2026-10-20 from api.nasdaq.com screener)
INSERT INTO sector_map (source, raw_label, sector) VALUES
    ('nasdaq', 'Technology', 'Information Technology'),
    ('nasdaq', 'Health Care', 'Health Care'),
    ('nasdaq', 'Finance', 'Financials'),
    ('nasdaq', 'Consumer Discretionary', 'Consumer Discretionary'),
    ('nasdaq', 'Consumer Staples', 'Consumer Staples'),
    ('nasdaq', 'Industrials', 'Industrials'),
    ('nasdaq', 'Energy', 'Energy'),
    ('nasdaq', 'Basic Materials', 'Materials'),
    ('nasdaq', 'Utilities', 'Utilities'),
    ('nasdaq', 'Real Estate', 'Real Estate'),
    ('nasdaq', 'Telecommunications', 'Communication Services')
ON CONFLICT (source, raw_label) DO NOTHING;

-- -----------------------------------------------------------------------------
-- effective_sector(security_id)
-- Order (#14): effective asset type ETF/FUND → 'ETF / Fund' (before
-- sector_override); else sector_override → sector → Unclassified.
-- Effective asset type = COALESCE(asset_type_override, asset_type).
-- NULL security_id (or missing row) → Unclassified [edge case page 5].
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION effective_sector(p_security_id INTEGER)
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
    SELECT CASE
        WHEN p_security_id IS NULL THEN 'Unclassified'
        ELSE COALESCE(
            (
                SELECT CASE
                    WHEN COALESCE(s.asset_type_override, s.asset_type) IN ('ETF', 'FUND')
                        THEN 'ETF / Fund'
                    ELSE COALESCE(s.sector_override, s.sector, 'Unclassified')
                END
                FROM securities s
                WHERE s.id = p_security_id
            ),
            'Unclassified'
        )
    END;
$$;

COMMENT ON FUNCTION effective_sector(INTEGER) IS
    'Effective sector: ETF/FUND (via asset_type_override or asset_type) → ETF / Fund; else sector_override → sector → Unclassified. NULL id → Unclassified.';

COMMIT;
