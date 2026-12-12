// Seed the fictional organization "Orya Services" with demo data.
// Every name, email and amount here is invented. Amounts are MAD minor units (centimes).
//
//   npm run db:seed     -> refuses if the database already has users
//   npm run db:fresh    -> drop schema, migrate, seed (local only)
import pg from 'pg';
import { loadEnv, requireUrl } from '../scripts/env.mjs';
import { hashPassword } from '../../src/server/auth/password.js';
import { DEMO_PASSWORD_DEFAULT } from '../../src/server/auth/demo.js';

loadEnv();
// Every seeded account gets this password (shown on the login page in demo mode).
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || DEMO_PASSWORD_DEFAULT;
const url = requireUrl(process.argv[2] ?? 'DATABASE_URL');

const MAD = (amount) => Math.round(amount * 100); // 48600.00 -> 4860000
const DAY = 24 * 60 * 60 * 1000;

// Deterministic pseudo-random numbers so every seed gives the same data.
function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261212);
const pick = (list) => list[Math.floor(rand() * list.length)];

const DEPARTMENTS = [
  { key: 'HR', name: 'Human resources', budget: 300000 },
  { key: 'OPS', name: 'Operations', budget: 300000 },
  { key: 'IT', name: 'IT', budget: 450000 },
  { key: 'MKT', name: 'Marketing', budget: 200000 },
  { key: 'FIN', name: 'Finance', budget: 80000 },
];

const USERS = [
  { key: 'admin', name: 'Nadia El Fassi', role: 'ADMIN', dept: null },
  { key: 'finance', name: 'Youssef Alaoui', role: 'FINANCE', dept: 'FIN' },
  { key: 'hrManager', name: 'Salma Idrissi', role: 'MANAGER', dept: 'HR' },
  { key: 'karim', name: 'Karim Benali', role: 'EMPLOYEE', dept: 'HR' },
  { key: 'imane', name: 'Imane Tazi', role: 'EMPLOYEE', dept: 'HR' },
  { key: 'omar', name: 'Omar Chraibi', role: 'EMPLOYEE', dept: 'HR' },
  { key: 'opsManager', name: 'Amina Berrada', role: 'MANAGER', dept: 'OPS' },
  { key: 'hassan', name: 'Hassan Ouazzani', role: 'EMPLOYEE', dept: 'OPS' },
  { key: 'itManager', name: 'Mehdi Lahlou', role: 'MANAGER', dept: 'IT' },
  { key: 'rachid', name: 'Rachid Amrani', role: 'EMPLOYEE', dept: 'IT' },
  { key: 'mktManager', name: 'Sara Kettani', role: 'MANAGER', dept: 'MKT' },
  { key: 'leila', name: 'Leila Bennani', role: 'EMPLOYEE', dept: 'MKT' },
  { key: 'finManager', name: 'Khalid Mansouri', role: 'MANAGER', dept: 'FIN' },
  { key: 'zineb', name: 'Zineb Haddad', role: 'EMPLOYEE', dept: 'FIN' },
];
const MANAGER_OF = { HR: 'hrManager', OPS: 'opsManager', IT: 'itManager', MKT: 'mktManager', FIN: 'finManager' };
const EMPLOYEES_OF = { HR: ['karim', 'imane', 'omar'], OPS: ['hassan'], IT: ['rachid'], MKT: ['leila'], FIN: ['zineb'] };

const emailOf = (name) =>
  name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '.') + '@orya.example';

// Hand-written requests shown in the designs, one or more per status.
const FEATURED = [
  { dept: 'HR', by: 'karim', title: 'Laptops for the HR team', status: 'SUBMITTED', daysAgo: 3,
    justification: 'The two HR assistants joining in January need laptops. Current spare stock is empty (checked with IT on Dec 8).',
    items: [['Laptop 14", 16 GB RAM, 512 GB SSD', 2, 21500], ['Laptop bag', 2, 450], ['USB-C docking station', 2, 2350]] },
  { dept: 'HR', by: 'imane', title: 'Training: workplace first aid', status: 'SUBMITTED', daysAgo: 2,
    justification: 'Mandatory refresher for 6 floor wardens.', items: [['First aid training, 1 day (per person)', 6, 1300]] },
  { dept: 'HR', by: 'karim', title: 'Ergonomic keyboards (6)', status: 'SUBMITTED', daysAgo: 1,
    justification: 'Replacement for worn keyboards in the HR open space.', items: [['Ergonomic keyboard', 6, 490]] },
  { dept: 'HR', by: 'karim', title: 'Office plants for the new floor', status: 'DRAFT', daysAgo: 0,
    justification: '', items: [['Indoor plant with pot', 8, 260]] },
  { dept: 'OPS', by: 'hassan', title: 'Office chairs (12)', status: 'MANAGER_APPROVED', daysAgo: 4,
    justification: 'Chairs in meeting rooms B and C are broken.', items: [['Office chair, adjustable', 12, 1830]] },
  { dept: 'IT', by: 'rachid', title: 'Annual antivirus renewal', status: 'MANAGER_APPROVED', daysAgo: 3,
    justification: 'Current licences expire on Dec 31.', items: [['Antivirus licence, 1 year (per device)', 80, 230]] },
  { dept: 'MKT', by: 'leila', title: 'Trade show booth materials', status: 'MANAGER_APPROVED', daysAgo: 5,
    justification: 'Booth for the regional trade fair in February.', items: [['Roll-up banner', 4, 1550], ['Booth furniture rental', 1, 30000]] },
  { dept: 'OPS', by: 'hassan', title: 'Forklift maintenance', status: 'FINANCE_APPROVED', daysAgo: 6,
    justification: 'Yearly safety inspection and maintenance.', items: [['Forklift maintenance service', 1, 8900]] },
  { dept: 'MKT', by: 'leila', title: 'Design software licences', status: 'RETURNED', daysAgo: 7,
    justification: 'Licences for the two new designers.', items: [['Design software, 1 year', 2, 4700]],
    returnComment: 'Please check whether the team plan is cheaper before resubmitting.' },
  { dept: 'IT', by: 'rachid', title: 'Meeting room screen', status: 'REJECTED', daysAgo: 9,
    justification: 'Bigger screen for room A.', items: [['75" display', 1, 14250]],
    rejectComment: 'Room A is being renovated next quarter; please request again after.' },
  { dept: 'FIN', by: 'zineb', title: 'Archive boxes', status: 'CANCELLED', daysAgo: 12,
    justification: 'Year-end archiving.', items: [['Archive box', 100, 18]] },
];

const TITLES = {
  HR: ['Recruitment fair stand', 'Printer toner (10)', 'Team building venue', 'Onboarding welcome kits', 'Payroll training'],
  OPS: ['Safety shoes', 'Pallet trucks', 'Cleaning supplies', 'Warehouse shelving', 'Delivery van tyres'],
  IT: ['Network switches', 'Spare monitors', 'Backup disks', 'Server memory upgrade', 'Laptop batteries'],
  MKT: ['Printed brochures', 'Photo shoot', 'Promotional items', 'Social media tool', 'Event catering'],
  FIN: ['Accounting book updates', 'Calculators', 'Secure shredder', 'Audit binders', 'Desk lamps'],
};

async function main() {
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    const { rows } = await db.query('SELECT count(*)::int AS n FROM users');
    if (rows[0].n > 0) {
      console.error('Database already has users. Use `npm run db:fresh` to reset (local only).');
      process.exitCode = 1;
      return;
    }

    await db.query('BEGIN');
    await db.query("SELECT set_config('app.action', 'seed', true)");

    const now = Date.now();
    const year = new Date(now).getUTCFullYear();
    const startOfYear = Date.UTC(year, 0, 1);

    // departments and users
    const dept = {};
    for (const d of DEPARTMENTS) {
      const r = await db.query('INSERT INTO departments (name) VALUES ($1) RETURNING id', [d.name]);
      dept[d.key] = { ...d, id: r.rows[0].id, committed: 0 };
    }
    const user = {};
    for (const u of USERS) {
      const r = await db.query(
        'INSERT INTO users (name, email, role, department_id, password_hash) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [u.name, emailOf(u.name), u.role, u.dept ? dept[u.dept].id : null, await hashPassword(DEMO_PASSWORD)],
      );
      user[u.key] = { ...u, id: r.rows[0].id };
    }
    for (const [key, managerKey] of Object.entries(MANAGER_OF)) {
      await db.query('UPDATE departments SET manager_id = $1 WHERE id = $2', [user[managerKey].id, dept[key].id]);
    }
    // from here on, changes are attributed to the admin in the audit log
    await db.query("SELECT set_config('app.actor_id', $1, true)", [String(user.admin.id)]);

    // build every request first, then insert in date order so numbers follow time
    const plans = [];

    // history: ordered requests spread over the year, for reports and budgets
    const monthsSoFar = new Date(now).getUTCMonth() + 1;
    for (let m = 0; m < monthsSoFar; m++) {
      const perMonth = 3 + Math.floor(rand() * 4);
      for (let i = 0; i < perMonth; i++) {
        const d = pick(DEPARTMENTS).key;
        const created = Math.min(startOfYear + (m * 30 + rand() * 25) * DAY, now - 15 * DAY);
        const qty = 1 + Math.floor(rand() * 8);
        const unit = Math.round((300 + rand() * 4200) / 10) * 10;
        const status = rand() < 0.1 ? 'REJECTED' : 'ORDERED';
        plans.push({
          dept: d, by: pick(EMPLOYEES_OF[d]), title: pick(TITLES[d]), status, created,
          justification: 'Routine purchase (demo data).',
          items: [[pick(TITLES[d]), qty, unit]],
          managerDays: 0.2 + rand() * 3, financeDays: 0.2 + rand() * 4,
          rejectComment: 'Not a priority this quarter (demo data).',
        });
      }
    }
    for (const f of FEATURED) {
      plans.push({ ...f, created: now - f.daysAgo * DAY - 2 * 3600 * 1000, managerDays: 1, financeDays: 1 });
    }
    plans.sort((a, b) => a.created - b.created);

    const counts = {};
    for (const p of plans) {
      await insertRequest(db, p, { dept, user, year, now });
      counts[p.status] = (counts[p.status] ?? 0) + 1;
    }

    // budgets: committed = finance-approved + ordered totals (what the app will maintain)
    for (const d of Object.values(dept)) {
      await db.query(
        'INSERT INTO budgets (department_id, fiscal_year, amount_minor, committed_minor) VALUES ($1, $2, $3, $4)',
        [d.id, year, MAD(d.budget), d.committed],
      );
    }

    // a few unread notifications for the HR manager
    await db.query(
      `INSERT INTO notifications (recipient_id, type, request_id)
       SELECT $1, 'REQUEST_SUBMITTED', id FROM requests
       WHERE department_id = $2 AND status = 'SUBMITTED'`,
      [user.hrManager.id, dept.HR.id],
    );

    await db.query('COMMIT');
    console.log(`Seeded Orya Services (fictional): ${USERS.length} users, ${plans.length} requests`, counts);
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await db.end();
  }
}

async function insertRequest(db, p, { dept, user, year, now }) {
  const d = dept[p.dept];
  const requester = user[p.by];
  const manager = user[MANAGER_OF[p.dept]];
  const finance = user.finance;
  const at = (ms) => new Date(Math.min(ms, now));

  const total = p.items.reduce((sum, [, q, unit]) => sum + q * MAD(unit), 0);
  // generated history must stay inside the budget: turn overflow into a rejection
  if (['FINANCE_APPROVED', 'ORDERED'].includes(p.status) && d.committed + total > MAD(d.budget) * 0.9) {
    p.status = 'REJECTED';
    p.rejectComment = 'Over the yearly budget (demo data).';
  }
  const submittedAt = p.status === 'DRAFT' ? null : at(p.created + 3600 * 1000);
  const managerAt = at(p.created + p.managerDays * DAY);
  const financeAt = at(p.created + (p.managerDays + p.financeDays) * DAY);

  const { rows: [num] } = await db.query('SELECT next_doc_number($1, $2) AS n', ['DA', year]);
  const { rows: [req] } = await db.query(
    `INSERT INTO requests (number, requester_id, department_id, fiscal_year, title, justification,
                           needed_by, status, total_minor, submitted_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11) RETURNING id`,
    [num.n, requester.id, d.id, year, p.title, p.justification,
     new Date(p.created + 30 * DAY).toISOString().slice(0, 10), p.status, total, submittedAt, at(p.created)],
  );
  let pos = 1;
  for (const [description, quantity, unit] of p.items) {
    await db.query(
      'INSERT INTO request_items (request_id, position, description, quantity, unit_price_minor) VALUES ($1, $2, $3, $4, $5)',
      [req.id, pos++, description, quantity, MAD(unit)],
    );
  }

  const approve = (step, approver, decision, when, comment = '') =>
    db.query(
      'INSERT INTO approvals (request_id, step, approver_id, decision, comment, decided_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [req.id, step, approver.id, decision, comment, when],
    );

  switch (p.status) {
    case 'MANAGER_APPROVED':
      await approve('MANAGER', manager, 'APPROVED', managerAt);
      break;
    case 'FINANCE_APPROVED':
    case 'ORDERED':
      await approve('MANAGER', manager, 'APPROVED', managerAt);
      await approve('FINANCE', finance, 'APPROVED', financeAt);
      d.committed += total;
      if (p.status === 'ORDERED') {
        const { rows: [po] } = await db.query('SELECT next_doc_number($1, $2) AS n', ['BC', year]);
        await db.query(
          'INSERT INTO purchase_orders (request_id, po_number, issued_by, issued_at) VALUES ($1, $2, $3, $4)',
          [req.id, po.n, finance.id, financeAt],
        );
      }
      break;
    case 'RETURNED':
      await approve('MANAGER', manager, 'RETURNED', managerAt, p.returnComment);
      break;
    case 'REJECTED':
      await approve('MANAGER', manager, 'REJECTED', managerAt, p.rejectComment);
      break;
    default:
      break; // DRAFT, SUBMITTED, CANCELLED: no decision yet
  }
}

await main();
