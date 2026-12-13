# Performance

How the app behaves with much more data than the demo, and what was changed
after measuring it. These numbers come from one local machine (PostgreSQL 16,
production build of Next.js); they are indicative, not a benchmark.

## Test data

`npm run db:perf` resets `PERF_DATABASE_URL` (a local database, never the demo),
migrates and seeds it, then runs `db/perf/load.sql`. It adds 60,000 synthetic
requests from January 2024 to today, with their items, approval steps and
purchase orders. That is about 113,000 approval steps and 340,000 audit rows.
Only recent requests are still pending, so approver inboxes stay realistic.
Pass another count with `npm run db:perf -- 200000`.

## Method

1. `auto_explain` was turned on for that database only, logging the plan of
   every query slower than 20 ms.
2. A Playwright script opened every main screen as each role.
3. Each slow plan was read, then fixed with an index or a rewrite, and
   measured again with `EXPLAIN (ANALYZE)`. "Before" was measured with the new
   indexes dropped inside a rolled-back transaction.

## What changed

| Query | Problem | Fix | Before | After |
| --- | --- | --- | ---: | ---: |
| Dashboard activity feed | Sorted every submission, decision and PO to keep 5 | Each branch keeps its own latest 5 first, from new `submitted_at`, `decided_at` and `issued_at` indexes | 66 ms | 1.3 ms |
| Dashboard recent requests | Sorted every visible request to keep 5 | Index on `requests (updated_at DESC, id DESC)` | 18 ms | 0.1 ms |
| Finance "To order" tab | Walked every finance approval ever made to find the 1,300 waiting ones | Start from requests in `FINANCE_APPROVED` (a `MATERIALIZED` CTE keeps the planner on that path) | 109 ms | 10 ms |
| Audit log, filter by request | Read the whole audit log | Expression index on the `request_id` in each row's JSON | 48 ms | 0.15 ms |
| Audit log, filter by action | Walked the log newest first until 51 entries matched | Index on `audit_log (action, at DESC)` | 42 ms | 0.1 ms |

The indexes are in `db/migrations/1765530000007_performance-indexes.sql`.

## Whole pages

Server time for the full HTML stream (`curl`, median of 5), with the 60,000
requests loaded:

| Screen | Time |
| --- | ---: |
| Dashboards (every role) | 25–52 ms |
| My requests, approvals inbox, To order | 51–65 ms |
| Audit log, first page | 95 ms |
| Audit log, filtered by request | 23 ms |
| Reports | 177 ms |

Reports stay the slowest page: the median and 90th percentile approval times
need every decision of the fiscal year (about 36,000 rows here), and the five
reports read a whole year. That is acceptable for an analytics page. If it grew
much larger, the next step would be a nightly summary table.

## Lighthouse

Lighthouse 13 against the production build with the 60,000-request database,
signed in as finance for the app pages:

| Page | Mobile (simulated slow 4G) | Desktop |
| --- | --- | --- |
| Login | Performance 96, Accessibility 100, Best practices 100 | 100, 100, 100 |
| Dashboard | 90, 100, 100 | 100, 100, 100 |
| Reports | 89, 100, 100 | 100, 100, 100 |
| Request detail | 91, 100, 100 | 100, 100, 100 |

Cumulative layout shift is 0 everywhere. On simulated mobile, the largest
paint is text inside streamed content (about 3 s under Lighthouse's slow-4G
model). The signed-in pages send `Cache-Control: no-store`, so the browser's
back/forward cache does not keep them. That is deliberate: they show private data.
