-- Up Migration

-- Indexes found with 60,000 synthetic requests (db/perf/load.sql) and
-- auto_explain: each one turns a full scan of a growing table into an index read.

-- Filter by action, newest first.
CREATE INDEX audit_log_action_at_idx ON audit_log (action, at DESC);
-- Filter by request: rows that belong to a request (items, steps, PO) carry
-- request_id in their JSON.
CREATE INDEX audit_log_request_idx ON audit_log (((coalesce(after, before) ->> 'request_id')::bigint));

-- Dashboards: most recently changed requests, and the activity feed.
CREATE INDEX requests_updated_idx ON requests (updated_at DESC, id DESC);
CREATE INDEX requests_submitted_at_idx ON requests (submitted_at DESC) WHERE submitted_at IS NOT NULL;
CREATE INDEX approval_steps_decided_at_idx ON approval_steps (decided_at DESC) WHERE decided_at IS NOT NULL;
CREATE INDEX purchase_orders_issued_at_idx ON purchase_orders (issued_at DESC);

-- "My requests": one requester's list, newest activity first.
DROP INDEX requests_requester_idx;
CREATE INDEX requests_requester_updated_idx ON requests (requester_id, updated_at DESC, id DESC);

-- Down Migration

DROP INDEX requests_requester_updated_idx;
CREATE INDEX requests_requester_idx ON requests (requester_id);
DROP INDEX purchase_orders_issued_at_idx;
DROP INDEX approval_steps_decided_at_idx;
DROP INDEX requests_submitted_at_idx;
DROP INDEX requests_updated_idx;
DROP INDEX audit_log_request_idx;
DROP INDEX audit_log_action_at_idx;
