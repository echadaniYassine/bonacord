import { describe, expect, it } from 'vitest';
import { pool, tx, makeDepartment, makeUser, uid } from './db.js';

async function makeRequest(c, { status = 'DRAFT' } = {}) {
  const deptId = await makeDepartment(c);
  const userId = await makeUser(c, { departmentId: deptId });
  const { rows: [n] } = await c.query("SELECT 'DA-2098-' || lpad((floor(random() * 1e6))::text, 6, '0') AS n");
  const { rows } = await c.query(
    `INSERT INTO requests (number, requester_id, department_id, fiscal_year, title, justification, status, submitted_at)
     VALUES ($1, $2, $3, 2098, $4, 'Because.', $5, CASE WHEN $5 = 'DRAFT' THEN NULL ELSE now() END) RETURNING id`,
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

  it('requires a comment to reject or return', async () => {
    await expect(tx(async (c) => {
      const { requestId, userId } = await makeRequest(c, { status: 'SUBMITTED' });
      await c.query("INSERT INTO approvals (request_id, step, approver_id, decision, comment) VALUES ($1, 'MANAGER', $2, 'REJECTED', '  ')", [requestId, userId]);
    })).rejects.toThrow(/approvals_comment_required/);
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
});
