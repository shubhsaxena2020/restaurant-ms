# Restaurant MS

Restaurant management system for Indian restaurants: cashier POS, phone captain app, KOT routing to kitchen stations, kitchen display (KDS), GST billing with split/merge and UPI, Swiggy/Zomato order queue (simulated), QR table ordering, recipe-based inventory, CRM and loyalty, reservations and waitlist, staff and attendance, reports and AI insights. Multi-outlet and fully white-label (brand, menu, taxes, tables, stations/printers, roles, rules, messages are all settings).

Built for the **fictional** demo brand **Kesar Kulhad Kitchen** (Kanpur): outlets **Swaroop Nagar** (`SWN`, 12 tables on 2 floors) and **Kakadeo** (`KKD`, 8 tables), 124 dishes with recipes, 13 staff, 60 days of history.

- **Live:** https://restaurant-ms-sable.vercel.app (health: `/api/health`, region `bom1`)
- **Repo:** https://github.com/shubhsaxena2020/restaurant-ms (private)
- Research: [research/RESEARCH.md](research/RESEARCH.md) · Plan: [docs/PLAN.md](docs/PLAN.md) · QA: [docs/QA.md](docs/QA.md) · Competitor comparison: [docs/COMPARISON.md](docs/COMPARISON.md)
- Same family as [Myra Clinic MS](https://github.com/shubhsaxena2020/myra-clinic-ms) and [Gym MS](https://github.com/shubhsaxena2020/gym-ms): Next.js App Router, TypeScript, Drizzle + postgres-js, Tailwind/shadcn, Playwright, GitHub Actions.

> All data on the live site is **fictional DEMO data** (staff and guest phones `90000…`, placeholder GSTIN `09AAAAA0000A1Z5`, placeholder FSSAI numbers). Do not enter real guest data until the owner steps below are done.

## Demo logins

| Role | Login | Password | Lands on |
|---|---|---|---|
| Owner (all outlets) | owner@kesar.demo | Owner@2026 | Dashboard (everything incl. settings, audit) |
| Manager (Swaroop Nagar) | manager@kesar.demo | Manager@2026 | Dashboard (discount/void/reopen, reports, AI, staff) |
| Manager (Kakadeo) | manager.kkd@kesar.demo | Manager@2026 | Dashboard |
| Captain / waiter | captain@kesar.demo or mobile 9000020011 | Captain@2026 | Captain phone app `/captain` |
| Cashier | cashier@kesar.demo | Cashier@2026 | POS `/pos` (discount up to 10%) |
| Kitchen (KDS screen) | kitchen@kesar.demo | Kitchen@2026 | Kitchen display `/kds` |
| Inventory / store | inventory@kesar.demo | Inventory@2026 | Inventory |

Other demo staff (same password per role): `captain2@`, `captain3@` (Vikram Yadav: planted "cancels after KOT" pattern for the anomaly detector), `captain.kkd@`, `captain2.kkd@`, `cashier.kkd@` (Mohit Arora: planted discount pattern), `kitchen.kkd@` (all `…@kesar.demo`). Guest QR menu: Settings → Floors & tables → **Print table QR stickers** → "open" under any table. Change every password (Staff & attendance → Edit → Reset password) before real use.

## What's built

**Service**
- **POS (cashier, desktop)**: tables and counter orders side by side, menu search (`/` to focus, Enter adds), portions (Half/Full), add-ons with min/max rules, kitchen notes, takeaway/own-delivery orders with packing and delivery charges.
- **Captain app (phone)**: live floor with table status colours, guest count, call-waiter/bill/water requests and pending QR orders flashing, add items, send KOT; unsent cart survives a dropped connection.
- **KOT routing**: one KOT per station (item → category → outlet default), numbered per outlet per business day, race-safe; cancel KOTs for items cancelled after sending; 58/80 mm print layouts.
- **Kitchen display**: per-station screens, timers (amber/red thresholds in Settings), start → ready, recall, all-day counts, new-ticket beep, offline indicator.
- **Billing**: GST tax invoice (CGST/SGST split, per tax group), discounts with reasons and role caps, complimentary (NC) items, loyalty redemption, voluntary service charge (off by default, never pre-applied: CCPA 2022 + Delhi HC 2025), round-off, split bill by items, merge/move tables, split payments (cash/UPI/card/wallet/on account), dynamic UPI QR, reopen (same bill number) and void with refund, duplicate-print marking, B2B GSTIN. Bill of supply for composition/unregistered; Swiggy/Zomato bills marked "GST paid by e-commerce operator u/s 9(5)". FSSAI number on every bill.
- **Day close / Z-report**: payments by mode, refunds, expected vs counted cash with float and petty cash, leakage checks (cancelled after KOT, NC, cancelled orders with KOTs, reprints), lock and owner reopen; business day changes at a configurable hour (default 04:00).
- **Online orders**: simulated Swiggy/Zomato inbound queue (signed, idempotent webhook `POST /api/aggregator/webhook`) with accept countdown and auto-reject, prep time, food ready → rider handover → delivered, commission/payout reconciliation.
- **QR table ordering**: signed per-table QR (guests cannot order to other tables), menu with veg filter, cart, order status, call waiter / water / bill; staff confirm (or auto-accept setting).

**Back office**: menu and recipe editor (BOM per portion, add-on recipes, food cost %, per-outlet price and 86/out-of-stock), inventory (stock value, low/negative stock, purchases with weighted-average cost, wastage with reasons, physical counts with variance, inter-outlet transfers, suppliers), customers (visits, spend, points ledger, birthdays, lapsed regulars, WhatsApp click-to-chat with consent), reservations (clash check, seat → opens table) and waitlist (quoted wait), staff (roles, outlets, weekly roster, attendance with late marks, password reset), clock in/out, reports (sales by day/hour/category/item, heatmap, channels, payment modes, food cost theoretical vs actual, wastage, captains, GST summary incl. 9(5), aggregator reconciliation, leakage lists, CSV exports), settings, audit log, multi-outlet switcher.

**AI insights (no paid model needed)**: demand forecast and prep list per station (same-weekday weighted average × capped trend), menu engineering (Kasavana-Smith stars/plowhorses/puzzles/dogs with actions), anomaly alerts (robust outliers on cancellations after KOT, discounts, reopened/reprinted bills, NC; cash variances), reorder suggestions (forecast × recipes × lead time, rounded to pack size), review reply drafts (English + Hinglish sentiment and topics), "ask your restaurant data" (intent matcher over live figures). Every screen says which engine answered. An OpenAI-compatible model is used **only** if `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL` are set; it receives aggregated figures only.

## Run locally

```bash
npm install
docker run -d --name rms-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=restaurant -p 55432:5432 postgres:16
echo "DATABASE_URL=postgres://postgres:postgres@localhost:55432/restaurant" >> .env.local
npm run db:migrate && npm run db:seed        # seed skips if users exist; SEED_DAYS=60 by default
npm run dev                                  # http://localhost:3000
npm test                                     # unit tests; add TEST_DATABASE_URL=postgres://… (separate DB) for the real-Postgres race tests
npm run build && npx next start -p 3217
E2E_BASE_URL=http://localhost:3217 npm run test:e2e   # Playwright, desktop + Pixel 7 (local app and database only)
```

There is **no in-memory fallback** in the app: without a database it refuses to start its data layer and `/api/health` returns 503 (the Gym MS lesson: per-instance demo databases broke production). After changing `src/db/schema.ts`: `npm run db:generate`.

## Fresh demo data before showing it

`npm run demo:reset` (with `DATABASE_URL` set) is a dry run: it prints the target, what would be deleted and inserted, and rolls back. `npm run demo:reset -- --apply --confirm=<code it printed>` writes. It keeps logins, settings and the outlets' ids (outlet details go back to the demo values), replaces everything else (including menu edits) and refuses a database that does not look like the demo.

## Tests

- `npm test`: 62 unit tests (Vitest): pure GST/AI maths, domain flows on PGlite, and **true-parallel races on a real Postgres** when `TEST_DATABASE_URL` points at a spare database (KOT and bill numbering, last free table, stock deduction, double settle, duplicate webhooks).
- `npm run test:e2e`: 30 Playwright tests, desktop and Pixel 7 (captain app, guest QR menu).
- CI on every push: lint, typecheck, unit + races on a Postgres service, migrate + seed twice, build, E2E against Postgres. The E2E tests write data, so they refuse to run unless both the app and its database are local; never point them at the live demo.
- `node scripts/perf-nav.mjs <url>`: page-load timings as the demo owner.
- Details and the bug log: [docs/QA.md](docs/QA.md).

## Environment variables

| Name | Needed | Purpose |
|---|---|---|
| `AUTH_SECRET` | yes | ≥ 32 chars; signs sessions, QR table tokens |
| `POSTGRES_URL` | set by the Supabase integration | Pooled **transaction-mode** URL (:6543) used by the app (`prepare: false`, SSL enforced) |
| `POSTGRES_URL_NON_POOLING` | set by the Supabase integration | Direct URL (:5432) for migrations and seed |
| `DATABASE_URL` / `MIGRATE_DATABASE_URL` | optional | Override the two above (the interim Prisma Postgres uses `DATABASE_URL`) |
| `DB_POOL_MAX` | optional | Connections per server instance (production: 3) |
| `AGGREGATOR_WEBHOOK_SECRET` | yes for the webhook | HMAC key for `x-signature` on `/api/aggregator/webhook` |
| `SHOW_DEMO_BANNER` | optional | `1` shows the DEMO banner and demo logins on the sign-in page |
| `DEMO_AUTO_REFRESH` | optional, off | `1` (with `SHOW_DEMO_BANNER=1`) rebuilds the demo data around the current time at sign-in (which waits for it) when it is over 2 hours old, or from an earlier business day, and the audit log shows no action in the last 30 minutes (adding items, kitchen-screen taps and guest QR orders are not logged). Visitor changes are lost |
| `SEED_DEMO` | optional | `1` seeds DEMO data during the Vercel build (only if the DB has no users) |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | optional | Any OpenAI-compatible endpoint. Unset = built-in engines (clearly labelled) |
| `PUBLIC_URL` | optional | Base URL printed in table QR codes (defaults to the request host) |

## Database

- **Now (interim):** a free **Prisma Postgres** created with `npx create-db` (Singapore, nearest region offered), migrated and seeded. The first one expired unclaimed on 3 Dec 2026 17:57; a new one was created, migrated, seeded (60 days of DEMO bills) and **claimed** into the owner's free Prisma workspace the same evening, so it no longer expires. Connection details are in the git-ignored `.env.db`.
- **Target:** Supabase in Mumbai (see owner step 1). Pooled URL for the app, direct URL for migrations, SSL enforced, RLS enabled on every table with no policies **and** all privileges revoked from Supabase's `anon`/`authenticated` roles after every migration, so the Supabase Data API exposes nothing.

## What the owner must do

1. **Create the Supabase database (free)**: Vercel dashboard → project **restaurant-ms** → **Storage** → **Create Database** → **Supabase** → region **Mumbai (ap-south-1)** → plan **Free** → environments: Production (and Preview if wanted) → **Create / Connect**. Then run from this folder:
   ```bash
   bash scripts/switch-to-supabase.sh
   ```
   It removes the interim `DATABASE_URL`, redeploys (the build migrates, locks the schema down and seeds DEMO data) and checks `/api/health`. The interim database is claimed, so this move is optional.
2. **AI (optional)**: nothing is required: every AI feature works without a model. To add one, set `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` (OpenAI-compatible) in Vercel. The Vercel AI Gateway is not used (it needs a card on file).
3. **Before real guests**: in Settings set the legal name, each outlet's GSTIN, FSSAI number and expiry, UPI ID, bill prefix; confirm the GST scheme and tax groups with your CA (default regular, GST 5% without ITC, prices exclusive); review menu prices and recipes; change all passwords and deactivate unneeded demo staff; then start from an empty database (`npm run db:migrate`, create the owner in Staff) and remove `SHOW_DEMO_BANNER`.
4. **Printers**: each station's printer is used from the browser of the device connected to it (58/80 mm layouts). Set the printer as the device's default and turn off headers/footers in the print dialog.
5. **Swiggy/Zomato**: real order flow needs an integration partner (e.g. UrbanPiper) that posts to `/api/aggregator/webhook` with the `AGGREGATOR_WEBHOOK_SECRET` signature. Until then use the simulate buttons on the Online page.
