-- =============================================================================
-- Migration 002: chat agent tables (conversations, messages, pending_actions,
-- watchlist) for CapitalPulse Phase 1 AI assistant.
--
-- Purpose: persist chat history, pending confirmable writes, and per-user
-- watchlists. Applied by Ankur to dev at checkpoint 2 (after M3); CI applies
-- on the disposable Postgres container only.
--
-- Manual rollback (dev only, after Ankur approval):
--   DROP TABLE IF EXISTS watchlist CASCADE;
--   DROP TABLE IF EXISTS pending_actions CASCADE;
--   DROP TABLE IF EXISTS messages CASCADE;
--   DROP TABLE IF EXISTS conversations CASCADE;
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- conversations
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conversations (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                     VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    title                       TEXT,
    summary                     TEXT,
    summary_upto_message_id     BIGINT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at                  TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_conversations_user_updated
    ON conversations (user_id, updated_at DESC)
    WHERE deleted_at IS NULL;

-- -----------------------------------------------------------------------------
-- messages
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS messages (
    id                BIGSERIAL PRIMARY KEY,
    conversation_id   UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id           VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    role              VARCHAR(20) NOT NULL,
    CONSTRAINT chk_messages_role
        CHECK (role IN ('user', 'assistant', 'system', 'tool')),
    content           JSONB NOT NULL,
    model_id          TEXT,
    input_tokens      INTEGER,
    output_tokens     INTEGER,
    cost_usd          NUMERIC(10, 6),
    latency_ms        INTEGER,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_user_created
    ON messages (user_id, created_at);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_id
    ON messages (conversation_id, id);

-- -----------------------------------------------------------------------------
-- pending_actions (watchlist / memory proposes; confirm within expires_at)
-- action_type matches contract ActionType strings (page 3).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pending_actions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    conversation_id   UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    action_type       VARCHAR(40) NOT NULL,
    payload           JSONB NOT NULL,
    status            VARCHAR(20) NOT NULL DEFAULT 'pending',
    CONSTRAINT chk_pending_actions_action_type
        CHECK (action_type IN (
            'add_to_watchlist',
            'remove_from_watchlist',
            'save_memory',
            'forget_memory'
        )),
    CONSTRAINT chk_pending_actions_status
        CHECK (status IN ('pending', 'executed', 'expired', 'cancelled')),
    result            JSONB,
    expires_at        TIMESTAMPTZ NOT NULL,
    executed_at       TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pending_actions_user_status
    ON pending_actions (user_id, status, expires_at);

-- -----------------------------------------------------------------------------
-- watchlist
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS watchlist (
    user_id       VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    security_id   INTEGER NOT NULL REFERENCES securities(id) ON DELETE CASCADE,
    note          TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_watchlist_user_security UNIQUE (user_id, security_id)
);

CREATE INDEX IF NOT EXISTS idx_watchlist_user
    ON watchlist (user_id);

COMMIT;
