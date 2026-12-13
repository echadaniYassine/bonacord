-- Synthetic volume for performance checks: run on a seeded database that is NOT
-- the demo (npm run db:perf does it on PERF_DATABASE_URL). Adds :count requests
-- spread from 2024 to now, with items, approval steps, purchase orders and the
-- audit rows the triggers write. Pending requests are only the recent ones, so
-- approver inboxes stay realistic. Numbers use 6 digits (DA-2025-100001) so they
-- never collide with the seed.
SET app.action = 'perf.load';

CREATE TEMP TABLE perf_people AS
SELECT row_number() OVER (ORDER BY u.id) AS rn, u.id, u.department_id, d.manager_id
  FROM users u JOIN departments d ON d.id = u.department_id
 WHERE d.manager_id IS NOT NULL AND d.manager_id <> u.id;

CREATE TEMP TABLE perf_gen AS
SELECT g, p.id AS requester_id, p.department_id, p.manager_id, x.r, x.ts,
       extract(year FROM x.ts)::int AS fy,
       (ARRAY['HARDWARE','SOFTWARE','FURNITURE','SERVICES','TRAINING','SUPPLIES'])[1 + g % 6] AS category,
       1 + (g % 5) AS qty1, (100000 + (g::bigint * 7919) % 2400000) AS price1,
       1 + (g % 3) AS qty2, (5000 + (g::bigint * 104729) % 300000) AS price2,
       CASE
         WHEN x.r < 0.06 THEN 'DRAFT'
         WHEN x.ts > now() - interval '30 days' AND x.r < 0.40 THEN 'SUBMITTED'
         WHEN x.ts > now() - interval '30 days' AND x.r < 0.60 THEN 'MANAGER_APPROVED'
         WHEN x.ts > now() - interval '60 days' AND x.r < 0.75 THEN 'FINANCE_APPROVED'
         WHEN x.r < 0.88 THEN 'ORDERED'
         ELSE 'REJECTED'
       END AS status
  FROM generate_series(1, :count) AS g
  CROSS JOIN LATERAL (
    SELECT random() + 0 * g AS r,
           timestamptz '2024-01-01' + random() * (now() - interval '3 days' - timestamptz '2024-01-01') AS ts
  ) x
  JOIN perf_people p ON p.rn = 1 + g % (SELECT count(*) FROM perf_people);

INSERT INTO requests (number, requester_id, department_id, fiscal_year, title, justification,
                      status, total_minor, version, submitted_at, created_at, updated_at, round, category)
SELECT 'DA-' || fy || '-' || (100000 + g), requester_id, department_id, fy,
       'Load test request ' || g, 'Synthetic data for performance checks.',
       status, qty1 * price1 + qty2 * price2, 1,
       CASE WHEN status <> 'DRAFT' THEN ts END, ts, ts,
       CASE WHEN status = 'DRAFT' THEN 0 ELSE 1 END, category
  FROM perf_gen;

CREATE TEMP TABLE perf_req AS
SELECT r.id, gen.* FROM perf_gen gen JOIN requests r ON r.number = 'DA-' || gen.fy || '-' || (100000 + gen.g);

INSERT INTO request_items (request_id, position, description, quantity, unit_price_minor)
SELECT id, 1, 'Main item', qty1, price1 FROM perf_req
UNION ALL
SELECT id, 2, 'Accessories', qty2, price2 FROM perf_req;

-- Line manager step.
INSERT INTO approval_steps (request_id, round, position, kind, assignee_id, status, decided_by, decided_at, comment, created_at)
SELECT id, 1, 1, 'LINE_MANAGER', manager_id,
       CASE status WHEN 'SUBMITTED' THEN 'PENDING' WHEN 'REJECTED' THEN 'REJECTED' ELSE 'APPROVED' END,
       CASE WHEN status <> 'SUBMITTED' THEN manager_id END,
       CASE WHEN status <> 'SUBMITTED' THEN ts + interval '1 day' END,
       CASE WHEN status = 'REJECTED' THEN 'Not in this quarter''s plan.' ELSE '' END, ts
  FROM perf_req WHERE status <> 'DRAFT';

-- Finance step.
INSERT INTO approval_steps (request_id, round, position, kind, assignee_id, status, decided_by, decided_at, created_at)
SELECT id, 1, 2, 'FINANCE', NULL,
       CASE WHEN status IN ('SUBMITTED', 'MANAGER_APPROVED') THEN 'PENDING'
            WHEN status = 'REJECTED' THEN 'SKIPPED' ELSE 'APPROVED' END,
       CASE WHEN status IN ('FINANCE_APPROVED', 'ORDERED') THEN (SELECT id FROM users WHERE role = 'FINANCE' ORDER BY id LIMIT 1) END,
       CASE WHEN status IN ('FINANCE_APPROVED', 'ORDERED') THEN ts + interval '2 days' END, ts
  FROM perf_req WHERE status <> 'DRAFT';

INSERT INTO purchase_orders (request_id, po_number, issued_by, issued_at)
SELECT id, 'BC-' || fy || '-' || (100000 + g), (SELECT id FROM users WHERE role = 'FINANCE' ORDER BY id LIMIT 1), ts + interval '3 days'
  FROM perf_req WHERE status = 'ORDERED';

-- Everything above ran in one transaction, so the triggers stamped every audit
-- row with the same time and transaction id: one giant audit entry. Spread them
-- out like real usage (one entry per request, at its creation time). Synthetic
-- database only: the append-only guard is lifted for this one statement.
ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_delete;
UPDATE audit_log a
   SET at = p.ts, tx_id = 1000000000 + p.id
  FROM perf_req p
 WHERE a.action = 'perf.load'
   AND p.id = CASE WHEN a.entity = 'requests' THEN a.entity_id
                   ELSE (a.after ->> 'request_id')::bigint END;
ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_delete;

ANALYZE;

SELECT status, count(*) FROM requests GROUP BY 1 ORDER BY 1;
SELECT (SELECT count(*) FROM approval_steps) AS steps, (SELECT count(*) FROM audit_log) AS audit_rows;
