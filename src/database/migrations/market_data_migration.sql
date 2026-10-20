-- =============================================================================
-- Migration: market data (securities, EOD prices, FX) + nightly portfolio snapshots
-- Counts as 001 (filename kept; already applied on the live database).
-- Never apply schema.sql to the live DB (it drops tables).
--
-- Idempotent for CI double-apply (IF NOT EXISTS / OR REPLACE). Live DB is not
-- re-run by bots — Ankur applies forward-only.
--
-- Manual rollback: drop securities-related tables/columns added here (dev only).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- securities: one row per instrument, independent of any user.
-- symbol is the base ticker WITHOUT exchange suffix (AAPL, SHOP, INFY, BRK.B).
-- Each price provider derives its own symbol from (market, symbol):
--   Yahoo SHOP.TO / INFY.NS, Alpha Vantage SHOP.TRT, Tiingo AAPL, NSE bhavcopy by ISIN.
-- symbol_overrides holds exceptions, e.g. {"alphavantage":"GPV.TRV","yahoo":"GPV.V"}.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS securities (
    id                SERIAL PRIMARY KEY,
    market            VARCHAR(2)   NOT NULL CHECK (market IN ('US', 'CA', 'IN')),
    symbol            VARCHAR(50)  NOT NULL,
    exchange          VARCHAR(20),                  -- NASDAQ, NYSE, TSX, TSXV, NSE, BSE (informational)
    isin              VARCHAR(12),                  -- primary match key for NSE/BSE bhavcopy
    currency          VARCHAR(3)   NOT NULL,        -- trading currency
    name              VARCHAR(255),
    symbol_overrides  JSONB        NOT NULL DEFAULT '{}'::jsonb,
    is_active         BOOLEAN      NOT NULL DEFAULT true,
    first_price_date  DATE,                         -- earliest stored price (backfill bookkeeping)
    last_price_date   DATE,                         -- latest stored price
    last_priced_at    TIMESTAMPTZ,
    last_price_error  TEXT,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_securities_market_symbol UNIQUE (market, symbol)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_securities_isin ON securities (isin) WHERE isin IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_securities_active_market ON securities (market) WHERE is_active;

-- -----------------------------------------------------------------------------
-- security_prices: one row per security per trading day (EOD).
-- Unadjusted prices: the close that day, which is what a holding was worth.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS security_prices (
    security_id  INTEGER       NOT NULL REFERENCES securities(id) ON DELETE CASCADE,
    price_date   DATE          NOT NULL,            -- trading date in the exchange's timezone
    close        NUMERIC(18,6) NOT NULL CHECK (close > 0),
    prev_close   NUMERIC(18,6) CHECK (prev_close > 0),
    open         NUMERIC(18,6),
    high         NUMERIC(18,6),
    low          NUMERIC(18,6),
    volume       BIGINT,
    is_final     BOOLEAN       NOT NULL DEFAULT true,
    source       VARCHAR(20)   NOT NULL,            -- nse_bhavcopy, bse_bhavcopy, tiingo, alphavantage, yahoo
    fetched_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (security_id, price_date)
);
-- The PK already serves "latest price per security" (ORDER BY price_date DESC).
CREATE INDEX IF NOT EXISTS idx_security_prices_date ON security_prices (price_date);

-- -----------------------------------------------------------------------------
-- fx_rates: daily rates, stored USD-based only (USD->CAD, USD->INR, ...).
-- Cross rates are derived on read: rate(A->B) = usdB / usdA.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fx_rates (
    base        VARCHAR(3)    NOT NULL,
    quote       VARCHAR(3)    NOT NULL,
    rate_date   DATE          NOT NULL,
    rate        NUMERIC(18,8) NOT NULL CHECK (rate > 0),
    source      VARCHAR(30)   NOT NULL,
    fetched_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (base, quote, rate_date),
    CHECK (base <> quote)
);

-- -----------------------------------------------------------------------------
-- job_runs: one row per nightly job run. The snapshot job reads this to confirm
-- today's market-data run finished before valuing holdings.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS job_runs (
    id           BIGSERIAL    PRIMARY KEY,
    job_name     VARCHAR(50)  NOT NULL,             -- market_data_sync, portfolio_snapshot, market_data_backfill
    run_date     DATE         NOT NULL,             -- business date the run covers (America/Toronto)
    status       VARCHAR(20)  NOT NULL DEFAULT 'running'
                 CHECK (status IN ('running', 'succeeded', 'partial', 'failed')),
    started_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ,
    stats        JSONB        NOT NULL DEFAULT '{}'::jsonb,   -- counts, failed symbols, duration
    error        TEXT
);
CREATE INDEX IF NOT EXISTS idx_job_runs_name_date ON job_runs (job_name, run_date DESC);

-- -----------------------------------------------------------------------------
-- holding_snapshots: what each holding was worth at each night's close.
-- Deliberately NO foreign key to holdings: history must survive a holding being
-- deleted or re-synced. Values are in the holding's own currency.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS holding_snapshots (
    snapshot_date     DATE          NOT NULL,
    holding_id        INTEGER       NOT NULL,
    user_id           VARCHAR(255)  NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    security_id       INTEGER       REFERENCES securities(id) ON DELETE SET NULL,
    symbol            VARCHAR(50)   NOT NULL,
    currency          VARCHAR(3)    NOT NULL,
    shares            NUMERIC(18,8) NOT NULL,
    price             NUMERIC(18,6),                 -- close used; NULL if no price available
    price_date        DATE,                          -- which close was used (can lag on holidays)
    market_value      NUMERIC(18,4),
    cost_basis        NUMERIC(18,4),                 -- total, as stored on the holding that night
    broker_source     VARCHAR(50),
    plaid_account_id  INTEGER,
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (snapshot_date, holding_id)
);
CREATE INDEX IF NOT EXISTS idx_holding_snapshots_user_date ON holding_snapshots (user_id, snapshot_date);

-- -----------------------------------------------------------------------------
-- portfolio_snapshots: per user, per day, per currency totals (native currency).
-- Read path for the net worth chart; convert with fx_rates of the same date.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS portfolio_snapshots (
    user_id          VARCHAR(255)  NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    snapshot_date    DATE          NOT NULL,
    currency         VARCHAR(3)    NOT NULL,
    market_value     NUMERIC(18,4) NOT NULL,
    cost_basis       NUMERIC(18,4),
    holdings_count   INTEGER       NOT NULL,
    unpriced_count   INTEGER       NOT NULL DEFAULT 0, -- holdings valued without a price that night
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, snapshot_date, currency)
);

-- -----------------------------------------------------------------------------
-- holdings: link to securities. Nullable; the jobs backfill it.
-- -----------------------------------------------------------------------------
ALTER TABLE holdings
    ADD COLUMN IF NOT EXISTS security_id INTEGER REFERENCES securities(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_holdings_security_id ON holdings (security_id);

-- -----------------------------------------------------------------------------
-- updated_at trigger for securities (function already exists in schema.sql;
-- recreate defensively in case it doesn't on this DB).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_securities_updated_at ON securities;
CREATE TRIGGER update_securities_updated_at
    BEFORE UPDATE ON securities
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- -----------------------------------------------------------------------------
-- Convenience view: latest price per security.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW latest_security_prices AS
SELECT DISTINCT ON (sp.security_id)
       sp.security_id, sp.price_date, sp.close, sp.prev_close, sp.source, sp.fetched_at
FROM security_prices sp
ORDER BY sp.security_id, sp.price_date DESC;

COMMIT;
