-- Up Migration

-- Append-only audit log, written by triggers so no code path can forget it.
--
-- Each transaction tells the triggers who is acting and why:
--   SELECT set_config('app.actor_id', '42', true), set_config('app.action', 'request.approve', true);
-- (third argument true = local to the transaction). Without it, actor is NULL and
-- action falls back to insert/update/delete.

CREATE TABLE audit_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  actor_id   bigint REFERENCES users (id),
  action     text NOT NULL,
  entity     text NOT NULL,
  entity_id  bigint NOT NULL,
  before     jsonb,
  after      jsonb
);
CREATE INDEX audit_log_entity_idx ON audit_log (entity, entity_id, at);
CREATE INDEX audit_log_at_idx ON audit_log (at DESC);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_id, at DESC);

CREATE FUNCTION audit_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_actor  bigint := nullif(current_setting('app.actor_id', true), '')::bigint;
  v_action text   := coalesce(nullif(current_setting('app.action', true), ''), lower(TG_OP));
  v_before jsonb  := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  v_after  jsonb  := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
BEGIN
  -- never store password hashes in the log
  v_before := v_before - 'password_hash';
  v_after  := v_after  - 'password_hash';

  -- skip no-op updates
  IF TG_OP = 'UPDATE' AND v_before = v_after THEN
    RETURN NULL;
  END IF;

  INSERT INTO audit_log (actor_id, action, entity, entity_id, before, after)
  VALUES (v_actor, v_action, TG_TABLE_NAME, coalesce(NEW.id, OLD.id), v_before, v_after);
  RETURN NULL;
END;
$$;

CREATE TRIGGER audit_departments     AFTER INSERT OR UPDATE OR DELETE ON departments     FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_users           AFTER INSERT OR UPDATE OR DELETE ON users           FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_budgets         AFTER INSERT OR UPDATE OR DELETE ON budgets         FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_requests        AFTER INSERT OR UPDATE OR DELETE ON requests        FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_request_items   AFTER INSERT OR UPDATE OR DELETE ON request_items   FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_approvals       AFTER INSERT OR UPDATE OR DELETE ON approvals       FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_purchase_orders AFTER INSERT OR UPDATE OR DELETE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION audit_row();

-- Append-only: UPDATE, DELETE and TRUNCATE on audit_log are refused by the database.
-- (Milestone 9 adds a least-privilege app role as a second layer.)
CREATE FUNCTION audit_log_is_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only (% refused)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER audit_log_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_is_append_only();
CREATE TRIGGER audit_log_no_truncate
  BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_is_append_only();

-- Down Migration

DROP TRIGGER audit_log_no_truncate ON audit_log;
DROP TRIGGER audit_log_no_update_delete ON audit_log;
DROP FUNCTION audit_log_is_append_only();
DROP TRIGGER audit_purchase_orders ON purchase_orders;
DROP TRIGGER audit_approvals ON approvals;
DROP TRIGGER audit_request_items ON request_items;
DROP TRIGGER audit_requests ON requests;
DROP TRIGGER audit_budgets ON budgets;
DROP TRIGGER audit_users ON users;
DROP TRIGGER audit_departments ON departments;
DROP FUNCTION audit_row();
DROP TABLE audit_log;
