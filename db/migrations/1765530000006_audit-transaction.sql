-- Up Migration

-- Audit log viewer (milestone 8b): one entry per user action.
-- One action = one database transaction (for example a submission updates the
-- request, replaces its items and plans the approval steps). Each audit row now
-- records the id of the transaction that wrote it, so the viewer can group them.
--
-- pg_current_xact_id() is the 64-bit transaction id: it never wraps around, so
-- it identifies one transaction for the life of the database cluster.
-- The column is added first, then given its default: rows written before this
-- migration keep NULL (the viewer groups those by their time, which is the
-- same for all the rows of one transaction: now() is the transaction start).
ALTER TABLE audit_log ADD COLUMN tx_id bigint;
ALTER TABLE audit_log ALTER COLUMN tx_id SET DEFAULT (pg_current_xact_id()::text::bigint);

-- The viewer lists actions newest first and pages with (at, tx_id) keys.
CREATE INDEX audit_log_at_tx_idx ON audit_log (at DESC, tx_id DESC);
DROP INDEX audit_log_at_idx;

-- Down Migration

CREATE INDEX audit_log_at_idx ON audit_log (at DESC);
DROP INDEX audit_log_at_tx_idx;
ALTER TABLE audit_log DROP COLUMN tx_id;