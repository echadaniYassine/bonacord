-- Up Migration

-- Rule-based approval chain (milestone 4).
--  * users.reports_to: the reporting line (who approves for whom)
--  * a DIRECTOR role, above the managers
--  * approval_rules: which steps apply, from which amount
--  * approval_steps: the chain planned for each request at submission,
--    with each decision. It replaces the fixed MANAGER/FINANCE approvals table.

-- 1. Director role and reporting lines --------------------------------------
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('EMPLOYEE', 'MANAGER', 'DIRECTOR', 'FINANCE', 'ADMIN'));

ALTER TABLE users DROP CONSTRAINT users_department_required;
ALTER TABLE users ADD CONSTRAINT users_department_required
  CHECK (role IN ('DIRECTOR', 'FINANCE', 'ADMIN') OR department_id IS NOT NULL);

ALTER TABLE users ADD COLUMN reports_to bigint REFERENCES users (id);
ALTER TABLE users ADD CONSTRAINT users_not_own_boss CHECK (reports_to <> id);
CREATE INDEX users_reports_to_idx ON users (reports_to);

-- A reporting line must never loop (A -> B -> A): checked with a recursive query.
CREATE FUNCTION users_no_reporting_cycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.reports_to IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    WITH RECURSIVE chain (id, depth) AS (
      SELECT NEW.reports_to, 1
      UNION ALL
      SELECT u.reports_to, c.depth + 1
        FROM chain c JOIN users u ON u.id = c.id
       WHERE u.reports_to IS NOT NULL AND c.depth < 50
    )
    SELECT 1 FROM chain WHERE id = NEW.id
  ) THEN
    RAISE EXCEPTION 'reporting line cycle for user %', NEW.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER users_no_reporting_cycle
  BEFORE INSERT OR UPDATE OF reports_to ON users
  FOR EACH ROW EXECUTE FUNCTION users_no_reporting_cycle();

-- 2. Approval rules -----------------------------------------------------------
CREATE TABLE approval_rules (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind             text NOT NULL CHECK (kind IN ('LINE_MANAGER', 'DIRECTOR', 'FINANCE')),
  min_total_minor  bigint NOT NULL DEFAULT 0 CHECK (min_total_minor >= 0),
  position         integer NOT NULL CHECK (position >= 1),
  active           boolean NOT NULL DEFAULT true,
  CONSTRAINT approval_rules_kind_unique UNIQUE (kind),
  CONSTRAINT approval_rules_position_unique UNIQUE (position)
);
-- Defaults: line manager always, director from 50,000.00 MAD, finance always (last).
INSERT INTO approval_rules (kind, min_total_minor, position) VALUES
  ('LINE_MANAGER', 0, 1),
  ('DIRECTOR', 5000000, 2),
  ('FINANCE', 0, 3);

-- 3. Approval steps (one row per step, per submission round) -----------------
ALTER TABLE requests ADD COLUMN round integer NOT NULL DEFAULT 0 CHECK (round >= 0);

CREATE TABLE approval_steps (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id   bigint NOT NULL REFERENCES requests (id),
  round        integer NOT NULL CHECK (round >= 1),
  position     integer NOT NULL CHECK (position >= 1),
  kind         text NOT NULL CHECK (kind IN ('LINE_MANAGER', 'DIRECTOR', 'FINANCE')),
  assignee_id  bigint REFERENCES users (id),          -- NULL = the finance queue
  status       text NOT NULL DEFAULT 'PENDING'
               CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'RETURNED', 'SKIPPED')),
  decided_by   bigint REFERENCES users (id),
  decided_at   timestamptz,
  comment      text NOT NULL DEFAULT '' CHECK (length(comment) <= 2000),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT approval_steps_position_unique UNIQUE (request_id, round, position),
  -- finance is a shared queue; every other step names one approver
  CONSTRAINT approval_steps_assignee CHECK ((kind = 'FINANCE') = (assignee_id IS NULL)),
  -- a decided step records who and when; a pending or skipped one does not
  CONSTRAINT approval_steps_decision_fields CHECK (
    (status IN ('PENDING', 'SKIPPED')) = (decided_by IS NULL AND decided_at IS NULL)
  ),
  -- rejecting or returning always needs a reason
  CONSTRAINT approval_steps_comment_required CHECK (
    status NOT IN ('REJECTED', 'RETURNED') OR length(trim(comment)) > 0
  )
);
CREATE INDEX approval_steps_request_idx ON approval_steps (request_id, round, position);
-- "what is waiting for me?" queries
CREATE INDEX approval_steps_pending_idx ON approval_steps (assignee_id, kind) WHERE status = 'PENDING';

CREATE TRIGGER audit_approval_rules AFTER INSERT OR UPDATE OR DELETE ON approval_rules
  FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_approval_steps AFTER INSERT OR UPDATE OR DELETE ON approval_steps
  FOR EACH ROW EXECUTE FUNCTION audit_row();

-- 4. Move existing decisions into approval_steps, then drop the old table ----
UPDATE requests SET round = 1
 WHERE id IN (SELECT DISTINCT request_id FROM approvals);

INSERT INTO approval_steps (request_id, round, position, kind, assignee_id, status, decided_by, decided_at, comment)
SELECT a.request_id, 1,
       CASE a.step WHEN 'MANAGER' THEN 1 ELSE 2 END,
       CASE a.step WHEN 'MANAGER' THEN 'LINE_MANAGER' ELSE 'FINANCE' END,
       CASE a.step WHEN 'MANAGER' THEN a.approver_id END,
       a.decision, a.approver_id, a.decided_at, a.comment
  FROM approvals a;

DROP TABLE approvals;

-- Down Migration

CREATE TABLE approvals (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id   bigint NOT NULL REFERENCES requests (id),
  step         text NOT NULL CHECK (step IN ('MANAGER', 'FINANCE')),
  approver_id  bigint NOT NULL REFERENCES users (id),
  decision     text NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED', 'RETURNED')),
  comment      text NOT NULL DEFAULT '' CHECK (length(comment) <= 2000),
  decided_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT approvals_comment_required CHECK (decision = 'APPROVED' OR length(trim(comment)) > 0)
);
CREATE INDEX approvals_request_idx ON approvals (request_id, decided_at);
CREATE INDEX approvals_approver_idx ON approvals (approver_id, decided_at);
CREATE TRIGGER audit_approvals AFTER INSERT OR UPDATE OR DELETE ON approvals
  FOR EACH ROW EXECUTE FUNCTION audit_row();
INSERT INTO approvals (request_id, step, approver_id, decision, comment, decided_at)
SELECT request_id, CASE kind WHEN 'FINANCE' THEN 'FINANCE' ELSE 'MANAGER' END,
       decided_by, status, comment, decided_at
  FROM approval_steps
 WHERE status IN ('APPROVED', 'REJECTED', 'RETURNED');

DROP TABLE approval_steps;
DROP TABLE approval_rules;
ALTER TABLE requests DROP COLUMN round;
DROP TRIGGER users_no_reporting_cycle ON users;
DROP FUNCTION users_no_reporting_cycle();
ALTER TABLE users DROP COLUMN reports_to;
-- the old schema has no DIRECTOR role: directors become admins (no department needed)
UPDATE users SET role = 'ADMIN' WHERE role = 'DIRECTOR';
ALTER TABLE users DROP CONSTRAINT users_department_required;
ALTER TABLE users ADD CONSTRAINT users_department_required
  CHECK (role IN ('FINANCE', 'ADMIN') OR department_id IS NOT NULL);
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('EMPLOYEE', 'MANAGER', 'FINANCE', 'ADMIN'));