# Database connections on Vercel (Prisma Postgres + postgres-js)

## Incident (4 Dec 2026, ~14:45-14:51 IST, furniture-ms)
`PostgresError: too many connections for role "prisma_migration"` (53300). A storefront build fired many parallel API calls. Each Vercel function instance opens its own postgres-js pool; frozen instances keep their sockets until reclaimed, so the role's limit filled up. It cleared by itself after ~6 minutes.

## What the Prisma docs say (https://www.prisma.io/docs/postgres/database/connection-pooling)
| Plan | Pooled (`pooled.db.prisma.io`) | Direct (`db.prisma.io`) |
|---|---|---|
| Free | 500 | 45 |
| Starter | 1,000 | 45 |
| Pro | 5,000 | 245 |
| Business | 10,000 | 495 |

- Pooled = transaction-mode PgBouncer; use it for all application traffic (serverless included). Direct is for migrations, `LISTEN/NOTIFY`, session `SET`, pg_dump, Studio.
- Pooled and direct share the same Postgres capacity (the pooler itself holds up to 25 / 25 / 125 / 250 server connections on Free / Starter / Pro / Business).
- Prisma's own advice: "Each function instance holds its own connections ... cap concurrency at the platform level or upgrade your plan", and "Using the direct hostname for application traffic" is a listed cause of "too many connections".
- The error named role `prisma_migration`, which suggests the app may be connected through the **direct** host (45 connections on Free/Starter, so ~9 instances at the old pool size of 5). Verify in the Vercel dashboard that `DATABASE_URL` / `POSTGRES_URL` host is `pooled.db.prisma.io`; keep the direct URL only in `MIGRATE_DATABASE_URL` / `POSTGRES_URL_NON_POOLING` (`src/db/url.ts` already prefers these for migrations/seed).
- The code already sets `prepare: false`, required behind a transaction-mode pooler.

## Pool size: default 2 per instance (was 5)
`DB_POOL_MAX` still overrides it.

- Budget: connections = instances x pool size. Vercel fans a burst out to many instances (one request each is typical), so the instance count, not the pool size, is the lever that matters, and each instance rarely needs more than 1-2 simultaneous queries.
- 1 would serialise the parallel queries a single page fires with Promise.all; 3+ only multiplies idle sockets held by frozen instances. 2 keeps a page's queries mostly parallel at 40% of the old footprint: on a 45-connection direct limit that is ~22 instances instead of ~9.
- This is a mitigation, not a ceiling guarantee. The real fixes are the pooled host and (optionally) limiting function concurrency.

## Transient retry (reads only)
`src/db/retry.ts` exports `withReadRetry(fn)`: on 53300, ECONNREFUSED, ETIMEDOUT, CONNECT_TIMEOUT or ECONNRESET it waits 150-400 ms (jittered) and runs `fn` once more. Anything else is rethrown immediately. It is used only for idempotent reads: `/api/health`, `/api/kds`, `/api/q/status`. Never wrap writes or anything inside a transaction.

Health endpoints report the failure kind (`too-many-connections`, `timeout`, `unreachable`) with HTTP 503 instead of a generic failure.

## Env var
`DB_POOL_MAX` (optional, integer). Leave unset to use 2.
