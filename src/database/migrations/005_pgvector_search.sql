-- =============================================================================
-- Migration 005: pgvector knowledge chunks and transaction embeddings (M7).
--
-- Purpose: store Titan Text Embeddings v2 vectors (1,024 dims) for the help
-- library and bank-transaction descriptions, plus a tsvector for hybrid search.
--
-- Requires the pgvector extension (CI image pgvector/pgvector:pg16).
--
-- Manual rollback (dev only, after Ankur approval):
--   DROP TRIGGER IF EXISTS trg_bank_transactions_tsv ON bank_transactions;
--   DROP FUNCTION IF EXISTS bank_transactions_tsv_refresh();
--   ALTER TABLE bank_transactions DROP COLUMN IF EXISTS description_embedding;
--   ALTER TABLE bank_transactions DROP COLUMN IF EXISTS description_tsv;
--   DROP TABLE IF EXISTS kb_chunks;
--   DROP TABLE IF EXISTS kb_documents;
--   DROP EXTENSION IF EXISTS vector;
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS kb_documents (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug        TEXT NOT NULL UNIQUE,
    title       TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kb_chunks (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id   UUID NOT NULL REFERENCES kb_documents(id) ON DELETE CASCADE,
    chunk_index   INTEGER NOT NULL,
    content       TEXT NOT NULL,
    embedding     vector(1024),
    UNIQUE (document_id, chunk_index)
);

ALTER TABLE bank_transactions
    ADD COLUMN IF NOT EXISTS description_tsv tsvector;

ALTER TABLE bank_transactions
    ADD COLUMN IF NOT EXISTS description_embedding vector(1024);

CREATE OR REPLACE FUNCTION bank_transactions_tsv_refresh() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.description_tsv := to_tsvector('simple', coalesce(NEW.description, ''));
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bank_transactions_tsv ON bank_transactions;
CREATE TRIGGER trg_bank_transactions_tsv
    BEFORE INSERT OR UPDATE OF description
    ON bank_transactions
    FOR EACH ROW
    EXECUTE FUNCTION bank_transactions_tsv_refresh();

UPDATE bank_transactions
   SET description_tsv = to_tsvector('simple', coalesce(description, ''))
 WHERE description_tsv IS NULL;

CREATE INDEX IF NOT EXISTS idx_bank_transactions_description_tsv
    ON bank_transactions USING gin (description_tsv);

COMMIT;
