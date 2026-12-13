-- Up Migration

-- Every request gets a purchase category from a fixed list (milestone 8a),
-- used by the "top categories" report. Same list as src/lib/categories.js.
ALTER TABLE requests ADD COLUMN category text NOT NULL DEFAULT 'SUPPLIES'
  CONSTRAINT requests_category_check
  CHECK (category IN ('HARDWARE', 'SOFTWARE', 'FURNITURE', 'SERVICES', 'TRAINING', 'SUPPLIES'));
-- The default only fills rows that existed before this migration:
-- from now on the app always chooses the category explicitly.
ALTER TABLE requests ALTER COLUMN category DROP DEFAULT;

-- Reports group committed spending by month: finance decisions by date.
CREATE INDEX approval_steps_finance_decided_idx ON approval_steps (decided_at)
  WHERE kind = 'FINANCE' AND status = 'APPROVED';

-- Down Migration

DROP INDEX approval_steps_finance_decided_idx;
ALTER TABLE requests DROP COLUMN category;