# Deploy: Neon and Vercel

The live demo runs on Vercel, with its database on Neon. You need three
connection strings and four settings. Nothing secret goes in the repository.

| Where | Name | Value |
| --- | --- | --- |
| GitHub secret | `DEMO_OWNER_DATABASE_URL` | Neon **owner** role, **direct** host (migrations, seed, reset) |
| GitHub secret | `DEMO_APP_DATABASE_URL` | the **app** role, **direct** host (the reset re-grants it) |
| Vercel env | `APP_DATABASE_URL` | the **app** role, **pooled** host (`-pooler` in the hostname). The app prefers it over `DATABASE_URL`, which the Neon integration sets to the owner role |
| Vercel env | `DEMO_MODE` | `1` (shows the one-click demo accounts) |

## 1. Neon

1. Create a Neon project. Pick the region closest to your Vercel functions.
2. Copy the connection string of the default owner role (named like
   `neondb_owner`), with **connection pooling off**: that is the direct host.
   Migrations need a direct connection.
3. Make up the app role: a name (`bonacord_app`) and a long random password,
   for example `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`.
   Build its two URLs from the owner one by changing user and password:
   - direct: `postgresql://bonacord_app:<password>@<direct-host>/neondb?sslmode=require`
   - pooled: the same with the `-pooler` host Neon shows when pooling is on.
4. From your machine, load the database once (PowerShell shown; the reset
   refuses non-local hosts unless `ALLOW_DB_RESET=1`):

   ```powershell
   $env:DATABASE_URL = "<owner direct URL>"
   $env:APP_DATABASE_URL = "<app direct URL>"
   $env:ALLOW_DB_RESET = "1"
   npm run db:reset:demo
   ```

   This drops the schema, runs every migration, loads the demo data and creates
   the app role with only the privileges it needs (`docs/security.md`).
   Then close the terminal so these variables don't stay set.

## 2. Vercel

1. Import the GitHub repository in Vercel. It detects Next.js. The Node.js
   version comes from `engines.node` in `package.json` (26.x).
2. Add the environment variables `APP_DATABASE_URL` (app role, pooled host)
   and `DEMO_MODE=1` for Production. If you connected Neon through the Vercel
   integration, leave its `DATABASE_URL` alone: the app uses `APP_DATABASE_URL`
   when it is set.
3. Deploy. Open the site, sign in with a demo account, and check that a request
   can be submitted and approved.

The app uses a `pg` pool with `attachDatabasePool` from `@vercel/functions`,
which closes idle connections before Vercel suspends a function. Pooled Neon
connections run in transaction mode: the app only uses `set_config(…, true)`
inside transactions, which that mode supports.

## 3. Nightly reset

Add the two GitHub secrets above (repository Settings, Secrets and variables,
Actions). `.github/workflows/reset-demo.yml` then resets the demo every night at
03:00 (UTC+0), and on demand with **Run workflow** in the Actions tab. Until the
secrets exist, it only prints a notice.

## Checks after the first deploy

- The login page shows the demo notice and the demo accounts.
- `curl -I https://<your-site>/login` shows the security headers and no
  `X-Powered-By`.
- Run the reset workflow once by hand, and check it succeeds.
- Add the live URL to the README.
