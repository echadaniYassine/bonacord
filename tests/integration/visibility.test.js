import { afterAll, describe, expect, it } from 'vitest';
import { canViewRequest } from '@/server/auth/rbac';
import { visibleRequestsWhere } from '@/server/requests/visibility';
import { makeDepartment, makeUser, pool, tx, uid } from './db.js';

// The SQL filter and the JavaScript rule must give the same answer for every
// role and status, or a list could show a request its detail page refuses.
// Year 2097 is used only by this file (numbering.test.js resets the 2099 counters).
describe('request visibility: SQL filter = rbac rule', () => {
  afterAll(() => pool.end());

  it('agrees for every user and request in a small organization', async () => {
    const { users, requestIds } = await tx(async (db) => {
      const hr = await makeDepartment(db);
      const it = await makeDepartment(db);
      const people = {
        employee: { role: 'EMPLOYEE', departmentId: hr },
        colleague: { role: 'EMPLOYEE', departmentId: hr },
        itEmployee: { role: 'EMPLOYEE', departmentId: it },
        manager: { role: 'MANAGER', departmentId: hr },
        itManager: { role: 'MANAGER', departmentId: it },
        director: { role: 'DIRECTOR', departmentId: null },
        finance: { role: 'FINANCE', departmentId: null },
        admin: { role: 'ADMIN', departmentId: null },
      };
      const users = [];
      for (const [key, p] of Object.entries(people)) {
        users.push({ key, id: await makeUser(db, p), ...p, active: true });
      }
      const byKey = Object.fromEntries(users.map((u) => [u.key, u]));
      const requestIds = [];
      // one draft and one submitted request per requester
      for (const who of ['employee', 'colleague', 'itEmployee', 'manager']) {
        for (const status of ['DRAFT', 'SUBMITTED']) {
          const { rows } = await db.query(
            `INSERT INTO requests (number, requester_id, department_id, fiscal_year, title, category, justification, status, submitted_at)
             VALUES (next_doc_number('DA', 2097), $1, $2, 2097, $3, 'SUPPLIES', 'Because', $4,
                     CASE WHEN $4 = 'DRAFT' THEN NULL ELSE now() END)
             RETURNING id`,
            [byKey[who].id, byKey[who].departmentId, `Visibility ${uid()}`, status],
          );
          requestIds.push(rows[0].id);
        }
      }
      return { users, requestIds };
    });

    const { rows: requests } = await pool.query(
      `SELECT id, requester_id AS "requesterId", department_id AS "departmentId", status
         FROM requests WHERE id = ANY($1)`,
      [requestIds],
    );

    for (const user of users) {
      const where = visibleRequestsWhere(user, { offset: 1 });
      const { rows } = await pool.query(
        `SELECT r.id FROM requests r WHERE r.id = ANY($1) AND ${where.sql}`,
        [requestIds, ...where.params],
      );
      const fromSql = rows.map((r) => String(r.id)).sort();
      const fromRule = requests.filter((r) => canViewRequest(user, r)).map((r) => String(r.id)).sort();
      expect(fromSql, `${user.key}`).toEqual(fromRule);
    }
  });
});