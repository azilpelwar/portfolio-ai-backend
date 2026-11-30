-- =============================================================================
-- Migration 006: user_memories (M8).
--
-- Purpose: short preferences the assistant may load into the system prompt.
-- Writes happen only after POST /chat/confirm. Max 30 rows per user is
-- enforced in the confirm transaction, not by a trigger.
--
-- Manual rollback (dev only, after Ankur approval):
--   DROP TABLE IF EXISTS user_memories;
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS user_memories (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    text        VARCHAR(200) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_user_memories_text_len
        CHECK (char_length(text) BETWEEN 1 AND 200)
);

CREATE INDEX IF NOT EXISTS idx_user_memories_user_created
    ON user_memories (user_id, created_at DESC);

COMMIT;
