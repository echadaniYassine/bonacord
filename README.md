# Bonacord

Purchase requests and approvals for a small organization. An employee writes a
request, their manager approves it (and the director, above a threshold),
finance reserves the budget and issues a numbered purchase order as a PDF. Every
change is kept in an audit log.

This is a **portfolio project**. The organization, "Orya Services", its people
and its amounts are fictional. It is not a replacement for a procurement system,
and it does not implement any public-procurement regulation.

![Finance dashboard on desktop, and the same screen on a phone in French](docs/screenshots/overview.webp)

**Live demo:** _link added after deployment_. Each role has a one-click demo
account on the login page. The demo data is reset every night.

## What it does

| Role | Can |
| --- | --- |
| Employee | Write, save and submit requests with line items; fix and resubmit a returned request; cancel their own |
| Manager | Approve, return (with a comment) or reject their team's requests |
| Director | Same, for requests of 50,000 MAD or more |
| Finance | Approve against the department budget, issue the purchase order (PDF); reports and CSV exports |
| Admin | Read the audit log: who changed what, when, with the before and after values |

Also: English and French, keyboard and screen-reader friendly, works on phones.

## Stack

- **Next.js 16** (App Router, Server Components, Server Actions, Partial
  Prerendering with `cacheComponents`), **React 19**, plain **JavaScript**
- **Tailwind CSS 4**, design tokens defined once in `src/app/globals.css`
- **PostgreSQL** with plain SQL through `pg` (parameterized queries only),
  migrations with `node-pg-migrate`
- **Zod** for input validation, `@react-pdf/renderer` for the purchase order
- Tests: **Vitest** (unit and integration against a real database),
  **Playwright** with **axe-core** (end-to-end, accessibility)

## Architecture

```mermaid
flowchart LR
  Browser -->|HTML stream, Server Actions| Next[Next.js on Vercel]
  Next --> Auth[Session + role check<br/>src/server/auth]
  Auth --> Services[Request service<br/>src/server/requests]
  Services --> Machine[Workflow rules<br/>pure functions<br/>src/server/workflow]
  Services -->|one transaction,<br/>row locked| PG[(PostgreSQL)]
  PG -->|triggers| Audit[audit_log<br/>append-only]
  Next --> Reports[Reports, CSV, PO PDF<br/>src/server/reports, po]
  Reports --> PG
```

- **The workflow is a pure function** (`src/server/workflow/machine.js`): given
  a request, its steps, who acts and what they want to do, it returns an error
  or exactly what must change. No database and no clock, so it is tested on its
  own. The service applies the result in one transaction, with the request row
  locked (`SELECT … FOR UPDATE`) and a version check against double submits.
- **The approval chain comes from data** (`approval_rules`): line manager,
  director above a threshold, then finance. If two steps resolve to the same
  person, they approve once.
- **The database enforces the rules it can**: checks on every status and
  amount, gap-free yearly numbers (`DA-2026-0001`, `BC-2026-0001`), and an audit
  log written by triggers that refuses `UPDATE`, `DELETE` and `TRUNCATE`.
- **Authorization happens on the server**, on every page, Server Action and
  route handler. Ids from the browser are looked up again and re-checked.

## Data model

```mermaid
erDiagram
  departments ||--o{ users : "has"
  users ||--o{ users : "reports_to"
  departments ||--o{ budgets : "per fiscal year"
  departments ||--o{ requests : ""
  users ||--o{ requests : "requester"
  requests ||--|{ request_items : "lines"
  requests ||--o{ approval_steps : "per round"
  users ||--o{ approval_steps : "assignee / decided_by"
  requests ||--o| purchase_orders : ""
  users ||--o{ notifications : "recipient"
  users ||--o{ sessions : ""
  requests {
    text number "DA-YYYY-NNNN"
    text status
    bigint total_minor "MAD centimes"
    int round "resubmissions"
    int version "optimistic lock"
  }
  approval_steps {
    text kind "LINE_MANAGER, DIRECTOR, FINANCE"
    text status "PENDING, APPROVED, ..."
  }
  budgets {
    bigint amount_minor
    bigint committed_minor
  }
  audit_log {
    text action
    jsonb before
    jsonb after
    bigint tx_id "groups one action"
  }
```

Amounts are stored as integers in minor units (centimes), never as floats.
`approval_rules`, `doc_counters` and `login_attempts` are left out of the diagram.

## Run it locally

You need Node 26 and Docker (or any PostgreSQL 16+).

```bash
npm install
cp .env.example .env          # local values, nothing secret
npm run db:up                 # PostgreSQL in Docker, with the test databases
npm run db:fresh              # migrate and load the demo data
npm run dev                   # http://localhost:3000
```

Sign in with a demo account on the login page (demo password: `bonacord-demo`).

## Tests

```bash
npm run db:fresh:test && npm test                  # unit + integration (Vitest)
npm run build && npm run db:fresh:e2e && npm run test:e2e   # Playwright + axe
```

GitHub Actions runs lint, both suites and the build on every push. The
end-to-end tests run the server as the least-privilege database role used in
production, on a desktop and a phone viewport.

More detail: [security](docs/security.md), [performance](docs/performance.md),
[deployment](docs/deploy.md).

## Honest limits

- One organization and one currency (MAD). No multi-tenancy.
- Notifications are in-app only: no email.
- No attachments (quotes, invoices) on requests, and no supplier list.
- Users, departments and approval thresholds are set by the seed and SQL. There
  is no admin screen to edit them yet.
- The purchase order is a demo document, marked as such. It is not connected to
  any accounting system.
- Content-Security-Policy allows inline scripts, because Next.js documents
  nonces as incompatible with Partial Prerendering. See [security](docs/security.md).
- The performance numbers come from one machine with synthetic data. They are
  indicative, not a benchmark.
