# Security

What the app does to protect its data, and how each point is checked. This is a
portfolio demo with fictional data: it is not a certified or audited system.

## Sign-in and sessions

- Passwords are hashed with Argon2id (Node's built-in `crypto.argon2`).
- A session is a random 256-bit token. The cookie holds the token; the database
  only stores its SHA-256 hash, so a database leak does not reveal live sessions.
- The cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in production, and expires
  after 8 hours (the server checks `expires_at` too).
- Failed logins are limited per email (5) and per IP (20) in a 15-minute window.

Checked by `tests/integration/auth.test.js` and `tests/e2e/security.e2e.js`.

## Authorization

- Every page, Server Action and route handler loads the user from the session on
  the server and checks the role. Ids from the browser are never trusted: the
  request is looked up again and the rule re-checked inside the transaction.
- All SQL uses parameters (`$1`, `$2`); no user input is concatenated into SQL.

Checked by `tests/integration/visibility.test.js`, `request-decisions.test.js`
and the role tests in `tests/e2e/security.e2e.js`.

## Database

- The audit log is written by triggers and is append-only: a trigger refuses
  `UPDATE`, `DELETE` and `TRUNCATE`.
- The app connects with a least-privilege role (`db/roles/app-role.mjs`). It can
  read the app tables, write only the tables and operations its code uses, and
  only insert into the audit log. It owns nothing, so it cannot drop or alter a
  table. Migrations and the seed use the owner role. Create the role with
  `npm run db:app-role -- OWNER_URL_VAR APP_URL_VAR`, and run it again after each
  migration.

Checked by `tests/integration/app-role.test.js`. The end-to-end tests run the
server as this role, and `tests/e2e/flow.e2e.js` takes a request from
submission to purchase order through it.

## HTTP headers

Set for every response in `next.config.mjs`: Content-Security-Policy,
`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
`frame-ancestors 'none'`, `Referrer-Policy`, `Permissions-Policy` and
`Strict-Transport-Security`. `X-Powered-By` is removed.

The CSP allows inline scripts and styles (`'unsafe-inline'`). A nonce-based
CSP needs every page to render on demand, which Next.js documents as
incompatible with Partial Prerendering, used here. Everything else is limited to
the app's own origin, and objects, framing and foreign form targets are blocked.

Checked by `tests/e2e/security.e2e.js`, which also fails on any CSP violation
reported in the console.

## Secrets and dependencies

- `.env` is ignored by git and has never been committed. `.env.example` lists
  every variable with placeholder values.
- `npm audit` reports no known vulnerabilities (checked December 2026).
