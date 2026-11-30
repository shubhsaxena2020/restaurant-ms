# QA log

Phases 4-7 (testing, bug hunt, comparison, re-test). Newest results at the top of each section.

## Test suites

| Suite | Where | What it covers |
|---|---|---|
| `tests/unit/pure.test.ts` | Vitest | GST maths (exclusive/inclusive, CGST/SGST rounding, multi-rate discount allocation, opt-in service charge with its own GST, composition/unregistered/9(5) bills, packing/delivery), exact allocation, business date after midnight, FY and ≤16-char bill numbers, money words, phones, UPI links, CSV injection guard, permission matrix, KOT station routing, recipe maths (portion factor, add-ons), QR token and webhook signatures (tamper), AI engines (forecast + trend cap, Kasavana-Smith, robust anomalies, reorder, Hinglish review sentiment and grounded replies, ask-data intents and periods), wait estimate, late marks |
| `tests/unit/domain.test.ts` | Vitest + PGlite (demo seed) | One running order per table, KOT split by station and numbering, recipe stock deduction, Kakadeo routing fallback, outlet availability, portion/add-on validation, cancel before cooking returns stock vs after cooking = wastage + cancel KOTs, captain limits (incl. no half-cancelled orders), move/merge, KDS bump, bill only after KOT, bill number format, discount cap/reason/manager, exact tenders + split payment + table freed + loyalty earn, loyalty redemption cap, service charge only when enabled + opted in, split bills, reopen keeps numbers, void refunds, day-close lock/reopen, aggregator idempotency/accept/9(5)/auto-reject, QR accept rules, purchases (weighted cost), wastage, counts, reservations (past/clash/seat), clock-in once, settings validation |
| `tests/unit/postgres.test.ts` | Vitest + **real Postgres 16** (`TEST_DATABASE_URL`; Docker locally, service container in CI) | RLS on every table; **true-parallel races**: 40 KOT numbers and 40 bill numbers unique and gap-free; 10 devices opening the last free table → exactly 1 order; 20 parallel KOTs deduct stock exactly; 6 simultaneous "Send KOT" on one order send once; 8 parallel settlements of one bill → 1; 8 duplicate webhook deliveries + 5 double-accepts → 1 order |
| `tests/e2e/roles.spec.ts` | Playwright | Health = real Postgres, signed-out redirect, wrong password, login for every role (incl. phone login) to the right home, forbidden-page sweep for captain/cashier/kitchen/inventory/manager, cashier sees no sales, KDS API and CSV closed to captains, unsigned webhook 401, tampered QR 404 |
| `tests/e2e/service.spec.ts` | Playwright | Cashier dine-in POS → KOT → GST bill (exact paise) → discount cap → split cash+UPI → printed bill (FSSAI, GSTIN, amount in words); takeaway with packing; KDS ticket bump to ready; simulated Swiggy order accept → food ready → handover; manager 20% discount and void |
| `tests/e2e/backoffice.spec.ts` | Playwright | Owner dashboard, reports + CSV, AI page (engine note, menu engineering, planted anomaly found, reorder, ask-data, review draft); menu 86 toggle + dish editor; inventory purchase + wastage + movements; reservations + waitlist; settings save, day close, audit, QR stickers; clock-in |
| `tests/e2e/phone.spec.ts` | Playwright, **Pixel 7** | Captain app: open table with guests, portion dialog, send KOT, no horizontal scroll. Guest QR menu: order → call waiter → manager accepts → guest sees "In the kitchen", no horizontal scroll |

## Bugs found and fixed

| # | Found by | Bug | Fix |
|---|---|---|---|
| 1 | Real-Postgres race test | **Accepting a Swiggy/Zomato order always failed on real Postgres** (passed on PGlite): the accept-window check put a JS `Date` inside a raw SQL template, which postgres-js sends as `Date.toString()` | Typed `gte(acceptBy, now)`; every raw-SQL date parameter audited (others are ISO strings) |
| 2 | Review (concurrency) | Two KOTs with different dishes could update overlapping ingredient stock rows in opposite order → deadlock under load | Stock updates always in ingredient-id order |
| 3 | E2E | **Labels pointed at the wrong inputs** when two forms on one page shared field names (booking + waitlist both have Name/Mobile): duplicate HTML ids | Field ids made unique with `useId` (accessibility + correct autofill) |
| 4 | E2E | After "Send to kitchen" the order briefly showed "No items yet" (cart cleared before the refreshed data arrived) | Cart clear and data refresh commit in one transition |
| 5 | E2E | On a billed order at 1440 px the item column overlapped the bill panel and covered the **Settle** button | Bill grid only splits at xl, panels `min-w-0`, bottom padding only while ordering |
| 6 | Bug hunt | Reservation, waitlist and "mark table clean" actions accepted any id: a manager pinned to one outlet could change another outlet's bookings | Outlet check on every such action (like orders/bills/KOTs) |
| 7 | Bug hunt | A captain cancelling a whole order with sent items cancelled the unsent ones and then failed, leaving a half-cancelled order | Permission checked before changing anything; regression test |
| 8 | Bug hunt | Day close accepted a future business date from a crafted form | Rejected server-side |
| 9 | Review | Dashboard "vs last week" compared today's partial sales with last week's full day (always showed a big drop) | Compares with last week up to the same hour |
| 10 | Review | Dine-in appeared twice in "Channels today" (captain and POS sources) | Channels grouped by type |
| 11 | Review | Z-report covers used `sum(distinct guests)` | Sum of guests over settled dine-in orders |
| 12 | Lint (React compiler rules) | Dialogs reset their state in effects (cascading renders); a component defined inside render on the printed bill; `Date.now()` in render | Remount with `key`, hoisted component, `nowMs()` helper |
| 13 | Build | A route file exported a helper (`csvCell`), which Next rejects at build time | Moved to `lib/csv.ts` |
| 14 | Seed review | Two outlets produced the same aggregator external id on the same day (unique violation) | Outlet code in demo external ids |
| 15 | **Production E2E** | **Taps before a screen finished hydrating were silently lost** (table tap, Send to kitchen, Ask): on the slower production link the button was visible but React was not attached yet; "Ask" even did a native form submit and reloaded the page. A captain on a slow phone would tap and nothing would happen | Every interactive control (tables, menu tiles, send/print/settle, online-order buttons, KDS bump, guest QR buttons, ask) is disabled until hydration (`useHydrated`), so it visibly waits instead of dropping the tap |
| 16 | Production timing | Sending a KOT took ~3.5 s on production: one stock upsert per ingredient × ~60 ms round trip to the interim Singapore DB | All stock changes of a KOT in one batched upsert (rows in ingredient order, so the deadlock fix stays); races re-run green |
| 17 | Production timing | Reports ran the item-sales query twice (items + categories) | Categories derived from the already-loaded items |
| 18 | E2E (1280 px window) | On the order page the menu tiles overflowed into the order column and covered **Cancel order**: the tile grid used viewport breakpoints while its column is much narrower than the viewport | Tile grid sized by its container (`auto-fill, minmax(160px, 1fr)`), both columns `min-w-0` |
| 19 | E2E hygiene | Each test run left the captain's test table occupied (captains cannot cancel sent items), so repeated runs ran out of free tables | The test ends with a manager cancelling that order |

## Bug-hunt checklist

| Area | How it was attacked | Result |
|---|---|---|
| Wrong roles / outlets | Forbidden-page sweep per role (E2E), every server action re-checks permission and outlet; captain → KDS API 401, CSV 403; staff pinned to an outlet cannot act on another outlet's orders, bills, KOTs, QR orders, bookings or tables | Pass (after #6) |
| Concurrency | Real Postgres: KOT/bill numbers, last table, stock deduction, double KOT send, double settle, duplicate webhooks, double accept | Exactly-once |
| Money & GST | Paise everywhere; per-component rounding; inclusive extraction; discount allocation across rates; service charge separate with own GST; 9(5) and composition bills; round-off line | Pass |
| Business day / IST | 01:00 IST belongs to the previous day; cut-off configurable; FY rollover 31 Mar/1 Apr; future day close blocked | Pass |
| Leakage | Cancel after KOT needs manager and prints cancel KOT; NC needs manager + reason; reopen keeps number and counts; void keeps number and refunds; reprints marked DUPLICATE and audited; anomaly detector finds the two planted patterns | Pass |
| Guest QR abuse | Signed table tokens (tamper → 404), per-IP and per-table rate limits, max 3 pending orders per table, staff confirmation by default, guests only see their own order status | Pass |
| Webhook | Bad/missing signature 401, malformed JSON 400, schema errors 422, 64 KB cap, rate limit, idempotent on (platform, external id) | Pass |
| Invalid input | Quantities 1-99, negative/over-precise rupees, discount > bill, bad GSTIN/FSSAI/UPI, past reservations, table clashes, unknown items/add-ons, CSV formula injection | Rejected with messages |

## Test runs (latest)

| Run | Result |
|---|---|
| Unit (Vitest: pure + PGlite domain + **real Postgres 16 races** in Docker) | **62 / 62** |
| E2E, local production build (desktop + Pixel 7) | **30 / 30** |
| CI on every push (lint, typecheck, unit incl. races, migrate+seed twice, build, E2E on real Postgres) | **green** on every commit since the CI was added (62/62 unit, 30/30 E2E) |
| **E2E against production** from GitHub's network (workflow "E2E against production", run 46428306176, 30 Nov 2026) | **30 / 30 passed, no retries needed** (4.1 min) |
| E2E against production from Shubh's laptop (same suite, 1 retry allowed) | 29 / 30 (26 first try + 3 on retry); the cashier dine-in flow failed twice with responses that never reached the browser. Vercel logs show those requests completed normally with no errors, and this laptop showed `ERR_CONNECTION_RESET` while loading pages, so these are local network failures, not app failures (the GitHub run above passes the same flow) |
| First production run, before fixes #15-#17 | 26 / 30 (lost taps before hydration, slow KOT send) |

## Performance (production, interim database)

Measured with `node scripts/perf-nav.mjs https://restaurant-ms-sable.vercel.app` (full page loads from Kanpur, owner login, 2 rounds): most screens 0.3-0.9 s; Reports (60-day aggregates) ~2.2 s; AI insights ~1.2 s. Vercel logs show each request paying a **~360-500 ms TLS connect** to the interim Prisma Postgres in Singapore (the pool is recycled after 5 s idle to avoid dead sockets on frozen serverless instances, a Gym MS lesson). With Supabase in Mumbai (same region as the functions) the connect drops to tens of ms and each query to ~1-2 ms, so these numbers should fall sharply after `scripts/switch-to-supabase.sh`; re-measure then.

## Known limitations / open issues

- Interim database is a temporary Prisma Postgres in Singapore (~60 ms per query and ~0.4 s per new connection from Mumbai); claim it before 3 Dec 2026 17:57 IST or attach Supabase (one command).
- No offline mode: if the internet drops, billing stops (only the captain's unsent cart is kept on the phone).
- Swiggy/Zomato are simulated: real orders need an integration partner posting to the signed webhook.
- Printing uses the browser print dialog per device (no silent printing to network printers; a local print agent would be needed).
- Rate limits are per serverless instance (in-memory).
- WhatsApp is click-to-chat (free); automatic sending needs the paid WhatsApp Business API.
