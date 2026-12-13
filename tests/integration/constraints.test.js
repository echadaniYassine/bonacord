import { describe, expect, it } from 'vitest';
import { pool, tx, makeDepartment, makeUser, uid } from './db.js';

async function makeRequest(c, { status = 'DRAFT' } = {}) {
  const deptId = await makeDepartment(c);
  const userId = await makeUser(c, { departmentId: deptId });
  const { rows: [n] } = await c.query("SELECT 'DA-2098-' || lpad((floor(random() * 1e6))::text, 6, '0') AS n");
  const { rows } = await c.query(
    `INSERT INTO requests (number, requester_id, department_id, fiscal_year, title, category, justification, status, submitted_at)
     VALUES ($1, $2, $3, 2098, $4, 'SUPPLIES', 'Because.', $5, CASE WHEN $5 = 'DRAFT' THEN NULL ELSE now() END) RETURNING id`,
    [n.n, userId, deptId, `Test ${uid()}`, status],
  );
  return { requestId: rows[0].id, deptId, userId };
}

describe('database constraints (rules that hold even if the app has a bug)', () => {
  it('refuses a budget whose committed amount exceeds the total', async () => {
    await expect(tx(async (c) => {
      const d = await makeDepartment(c);
      await c.query('INSERT INTO budgets (department_id, fiscal_year, amount_minor, committed_minor) VALUES ($1, 2098, 100, 101)', [d]);
    })).rejects.toThrow(/budgets_committed_range/);
  });

  it('refuses to commit more than the budget with an UPDATE', async () => {
    await expect(tx(async (c) => {
      const d = await makeDepartment(c);
      await c.query('INSERT INTO budgets (department_id, fiscal_year, amount_minor) VALUES ($1, 2098, 1000)', [d]);
      await c.query('UPDATE budgets SET committed_minor = committed_minor + 1001 WHERE department_id = $1', [d]);
    })).rejects.toThrow(/budgets_committed_range/);
  });

  it('refuses an unknown request status', async () => {
    await expect(tx((c) => makeRequest(c, { status: 'APPROVED_BY_MAGIC' }))).rejects.toThrow(/requests_status_check/);
  });

  it('refuses a category outside the fixed list', async () => {
    await expect(tx(async (c) => {
      const { requestId } = await makeRequest(c, { status: 'DRAFT' });
      await c.query("UPDATE requests SET category = 'GIFTS' WHERE id = $1", [requestId]);
    })).rejects.toThrow(/requests_category_check/);
  });

  it('requires a comment to reject or return a step', async () => {
    await expect(tx(async (c) => {
      const { requestId, userId } = await makeRequest(c, { status: 'SUBMITTED' });
      await c.query(
        `INSERT INTO approval_steps (request_id, round, position, kind, assignee_id, status, decided_by, decided_at, comment)
         VALUES ($1, 1, 1, 'LINE_MANAGER', $2, 'REJECTED', $2, now(), '  ')`, [requestId, userId]);
    })).rejects.toThrow(/approval_steps_comment_required/);
  });

  it('a finance step has no named assignee, every other step has one', async () => {
    await expect(tx(async (c) => {
      const { requestId, userId } = await makeRequest(c, { status: 'SUBMITTED' });
      await c.query("INSERT INTO approval_steps (request_id, round, position, kind, assignee_id) VALUES ($1, 1, 1, 'FINANCE', $2)", [requestId, userId]);
    })).rejects.toThrow(/approval_steps_assignee/);
    await expect(tx(async (c) => {
      const { requestId } = await makeRequest(c, { status: 'SUBMITTED' });
      await c.query("INSERT INTO approval_steps (request_id, round, position, kind) VALUES ($1, 1, 1, 'LINE_MANAGER')", [requestId]);
    })).rejects.toThrow(/approval_steps_assignee/);
  });

  it('a decided step must say who decided and when', async () => {
    await expect(tx(async (c) => {
      const { requestId, userId } = await makeRequest(c, { status: 'SUBMITTED' });
      await c.query("INSERT INTO approval_steps (request_id, round, position, kind, assignee_id, status) VALUES ($1, 1, 1, 'LINE_MANAGER', $2, 'APPROVED')", [requestId, userId]);
    })).rejects.toThrow(/approval_steps_decision_fields/);
  });

  it('refuses a quantity of 0 and computes line totals in the database', async () => {
    await expect(tx(async (c) => {
      const { requestId } = await makeRequest(c);
      await c.query("INSERT INTO request_items (request_id, position, description, quantity, unit_price_minor) VALUES ($1, 1, 'Dock', 0, 235000)", [requestId]);
    })).rejects.toThrow(/request_items_quantity_check/);

    const total = await tx(async (c) => {
      const { requestId } = await makeRequest(c);
      const { rows } = await c.query(
        "INSERT INTO request_items (request_id, position, description, quantity, unit_price_minor) VALUES ($1, 1, 'Laptop', 2, 2150000) RETURNING line_total_minor",
        [requestId],
      );
      return rows[0].line_total_minor;
    });
    expect(Number(total)).toBe(4300000); // 2 x 21,500.00 MAD
  });

  it('refuses a malformed purchase order number', async () => {
    await expect(tx(async (c) => {
      const { requestId, userId } = await makeRequest(c, { status: 'SUBMITTED' });
      await c.query("INSERT INTO purchase_orders (request_id, po_number, issued_by) VALUES ($1, 'PO-7', $2)", [requestId, userId]);
    })).rejects.toThrow(/purchase_orders_number_format/);
  });

  it('keeps pool usable', async () => {
    const { rows } = await pool.query('SELECT 1 AS ok');
    expect(rows[0].ok).toBe(1);
  });
});

describe('users', () => {
  it('requires a department for employees and managers', async () => {
    await expect(tx((c) => makeUser(c, { role: 'EMPLOYEE' }))).rejects.toThrow(/users_department_required/);
  });

  it('accepts a director without a department', async () => {
    await expect(tx((c) => makeUser(c, { role: 'DIRECTOR' }))).resolves.toBeDefined();
  });

  it('refuses a reporting line that loops back (A -> B -> C -> A)', async () => {
    await expect(tx(async (c) => {
      const a = await makeUser(c, { role: 'DIRECTOR' });
      const b = await makeUser(c, { role: 'DIRECTOR' });
      const d = await makeUser(c, { role: 'DIRECTOR' });
      await c.query('UPDATE users SET reports_to = $1 WHERE id = $2', [a, b]);
      await c.query('UPDATE users SET reports_to = $1 WHERE id = $2', [b, d]);
      await c.query('UPDATE users SET reports_to = $1 WHERE id = $2', [d, a]);
    })).rejects.toThrow(/reporting line cycle/);
  });

  it('refuses reporting to yourself', async () => {
    await expect(tx(async (c) => {
      const a = await makeUser(c, { role: 'DIRECTOR' });
      await c.query('UPDATE users SET reports_to = id WHERE id = $1', [a]);
    })).rejects.toThrow(/reporting line cycle|users_not_own_boss/) // the trigger runs before the CHECK;
  });
});