# Restaurant MS: build plan (Phase 2, DEFINING)

Industry-level restaurant management system for Indian restaurants: cashier POS, phone captain app, kitchen display, billing with GST, aggregator queue, inventory with recipes, CRM/loyalty, reservations, staff, reports, AI insights, customer QR menu with table ordering. Third product in the family after **Myra Clinic MS** and **Gym MS** (same stack and conventions). Research: [research/RESEARCH.md](../research/RESEARCH.md).

Demo brand (fictional): **Kesar Kulhad Kitchen**, Kanpur, two outlets: **Swaroop Nagar** (`SWN`, casual dining, 2 floors, 12 tables) and **Kakadeo** (`KKD`, QSR + dine-in, 8 tables). North Indian, Chinese, South Indian, beverages; ~120 items; 60 days of history.

## 1. Architecture

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js 16 App Router, React 19, Server Components + Server Actions, TypeScript strict | Same as gym-ms/myra; one deployable |
| UI | Tailwind v4 + shadcn/ui (Radix), lucide, server-rendered SVG charts | Same family look; fast on cheap Android phones |
| DB | **Real Postgres everywhere it runs**: Supabase (Mumbai) target; interim free Prisma Postgres (`npx create-db`); local Docker Postgres 16; CI Postgres service. **No in-memory fallback in the app** (gym-ms lesson: per-instance demo DBs broke production E2E). PGlite only inside unit tests | Shared state across serverless instances from day one |
| ORM | Drizzle ORM + drizzle-kit SQL migrations; postgres-js | Typed queries, reviewable SQL |
| Connections | `POSTGRES_URL` pooled (transaction mode, `prepare: false`) for the app, `POSTGRES_URL_NON_POOLING` direct for migrations; SSL required off-localhost; idle pool recycle (serverless freeze safety) | Proven in gym-ms/myra |
| Supabase exposure | RLS enabled on every table with **no policies** (deny-all for `anon`/`authenticated`), plus `REVOKE ALL` from those roles after each migration | Supabase Data API cannot read anything |
| Region | Vercel `bom1` (Mumbai), next to Supabase ap-south-1 | Low DB latency once on Supabase |
| Auth | Email **or phone** + password (bcrypt), signed JWT cookie bound to a revocable DB session, 30 s per-instance session cache, failed-login lockout | Staff often have no email |
| Authorisation | One permission matrix (`lib/permissions.ts`) checked in every page, action and route (`requirePage`/`requirePerm`); `proxy.ts` only checks cookie presence | Defence in depth |
| Realtime | Short polling of tiny JSON endpoints (KDS 4 s, floor/captain 8 s, online queue 5 s, QR order status 6 s) | Works on Vercel free tier; no websocket service |
| Printing | Browser printing of 58/80 mm KOT and bill layouts (`window.print`), station printer names/widths/copies in Settings | No paid print service; a print agent can read the same layouts later |
| AI | Deterministic/statistical engines for every feature; optional OpenAI-compatible LLM only when `AI_BASE_URL` + `AI_API_KEY` + `AI_MODEL` are set; clear on-screen note when absent. **No Vercel AI Gateway** (needs a card) | Works with zero paid AI |
| Tenancy | One deployment + database per brand; many outlets per brand; menu shared with per-outlet availability/price overrides | Simple white-label |

Performance: pages are Server Components that run their queries with `Promise.all`; settings and sessions cached per instance; indexes on every FK and filter column; `perf` log lines for slow steps.

## 2. Roles and permissions

Roles: **owner, manager, captain** (waiter), **cashier, kitchen, inventory**. Guests use the public QR menu without an account.

| Capability | Owner | Manager | Captain | Cashier | Kitchen | Inventory |
|---|---|---|---|---|---|---|
| Dashboard (ops) / sales figures | ✓/✓ | ✓/✓ | — | ✓/— | — | — |
| Floor plan, open/move tables | ✓ | ✓ | ✓ | ✓ | — | — |
| Captain app (take orders, send KOT) | ✓ | ✓ | ✓ | ✓ | — | — |
| Cashier POS | ✓ | ✓ | — | ✓ | — | — |
| Cancel item **before** KOT / **after** KOT | ✓/✓ | ✓/✓ | ✓/— | ✓/— | — | — |
| Merge / split orders | ✓ | ✓ | ✓ | ✓ | — | — |
| KDS (start/ready/recall) | ✓ | ✓ | — | — | ✓ | — |
| Mark item out of stock (86) | ✓ | ✓ | — | ✓ | ✓ | — |
| Bill, settle, reprint | ✓ | ✓ | print only | ✓ | — | — |
| Discount ≤ cashier limit / any | ✓/✓ | ✓/✓ | — | ✓/— | — | — |
| Complimentary (NC), reopen bill, void bill | ✓ | ✓ | — | — | — | — |
| Day close / reopen day | ✓/✓ | ✓/— | — | ✓/— | — | — |
| Online orders (aggregator + QR queue) | ✓ | ✓ | QR only | ✓ | view | — |
| Menu, recipes, prices | ✓ | ✓ | — | — | — | view recipes |
| Inventory: view / purchases, counts, transfers / wastage | ✓ | ✓ | — | view | view/—/✓ | ✓ |
| Customers & loyalty | ✓ | ✓ | lookup | ✓ | — | — |
| Reservations & waitlist | ✓ | ✓ | ✓ | ✓ | — | — |
| Clock in/out (self) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Staff, roster, attendance | ✓ | ✓ (not owners) | — | — | — | — |
| Reports, AI insights | ✓ | ✓ | — | — | — | reorder only |
| Settings | ✓ | menu/floor/stations | — | — | — | — |
| Audit log | ✓ | — | — | — | — | — |
| All outlets | ✓ | own outlet | own | own | own | own |

## 3. Data model (Postgres; money = integer **paise**; quantities `numeric(14,3)`; IST dates)

```
outlets(id, name, code, address, phone, gstin, fssai, fssai_expiry, bill_prefix, state_code, upi_id, active)
settings(key PK, value jsonb)                      brand, billing, taxes, ops, loyalty, aggregators, ai, reasons, shifts
counters(key PK, value)                            atomic: kot:{outlet}:{bizdate}, ord:{outlet}:{bizdate}, bill:{outlet}:{FY}
users(id, name, email?, phone?, password_hash, role, outlet_id?, active, session_version, failed_logins, locked_until, last_login_at)
user_sessions(id, user_id, ip, user_agent, created_at, last_seen_at, revoked_at)
floors(id, outlet_id, name, sort)  tables(id, outlet_id, floor_id, name, seats, sort, active, cleaning_since)
stations(id, outlet_id, code, name, printer_name, paper_width, copies, is_default, active)  unique(outlet_id, code)
menu_categories(id, name, station_code, sort, active)
menu_items(id, category_id, name, short_code unique, description, food_type[veg|nonveg|egg], price, tax_group_id,
           station_code?, prep_minutes, packing_charge, on_aggregators, active, sort, tags)
item_variants(id, item_id, name, price, recipe_factor, sort)     e.g. Half 0.5 / Full 1
addon_groups(id, name, min_select, max_select)  addons(id, group_id, name, price, food_type)  item_addon_groups(item_id, group_id)
item_outlets(item_id, outlet_id, available, price_override)       per-outlet 86 and price
customers(id, phone unique, name, email, birthday, anniversary, tags, notes, marketing_ok, visits, spent, last_visit_at, points, due)
loyalty_ledger(id, customer_id, bill_id, points, kind[earn|redeem|adjust], note, at)
orders(id, outlet_id, number (daily token), business_date, type[dine_in|takeaway|delivery|online], source[pos|captain|qr|swiggy|zomato|phone],
       table_id?, guests, captain_id, customer_id?, status[open|billed|settled|cancelled|merged], notes, delivery_address, created_by,
       created_at, closed_at)     PARTIAL UNIQUE(table_id) WHERE status IN ('open','billed')  -- one running order per table
order_items(id, order_id, item_id, variant_id?, name, variant_name, qty, unit_price, addons jsonb, addon_total, notes, station_code,
            kot_id?, status[new|sent|ready|served|cancelled], complimentary, nc_reason, cancel_reason, cancelled_by, cancelled_after_kot,
            stock_deducted, created_by, created_at)
kots(id, outlet_id, order_id, business_date, number, station_code, kind[new|cancel], status[new|preparing|ready|served|cancelled],
     created_by, created_at, started_at, ready_at, printed_count)   UNIQUE(outlet_id, business_date, number)
bills(id, outlet_id, order_id, number unique, business_date, customer_id?, split_label, subtotal, discount, discount_reason, discount_by,
      loyalty_points, loyalty_value, packing, delivery, service_charge, service_tax, taxable, tax_total, taxes jsonb, round_off, total,
      paid, status[open|settled|void], tax_mode[gst|composition|unregistered|eco_9_5], printed_count, modified_count, void_reason,
      voided_by, created_by, created_at, settled_at)
bill_items(id, bill_id, order_item_id, name, qty, unit_price, amount, tax_group_id)
payments(id, bill_id, outlet_id, business_date, mode[cash|upi|card|wallet|online|due], amount, reference, kind[payment|refund], created_by, at)
day_closes(id, outlet_id, business_date, totals jsonb, expected_cash, counted_cash, variance, note, closed_by, closed_at, reopened_at)  UNIQUE(outlet_id, business_date)
cash_moves(id, outlet_id, business_date, kind[float|in|out], amount, reason, by, at)        petty cash for day close
aggregator_orders(id, outlet_id, platform, external_id, status[placed|accepted|rejected|auto_rejected|ready|picked_up|delivered|cancelled],
                  payload jsonb, customer_name, item_total, platform_fee, accept_by, prep_minutes, order_id?, reject_reason,
                  received_at, accepted_at, ready_at, picked_at)   UNIQUE(platform, external_id)
qr_orders(id, outlet_id, table_id, items jsonb, guest_name, guest_phone, status[pending|accepted|rejected], order_id?, ip_hash, created_at, decided_by)
table_requests(id, outlet_id, table_id, kind[waiter|bill|water], status[open|done], created_at, done_by)
ingredients(id, name, unit[kg|l|pc|pack], category, cost_per_unit (paise), reorder_level, par_level, lead_days, supplier_id?, active)
stock(outlet_id, ingredient_id, qty)  PK(outlet_id, ingredient_id)
recipe_lines(id, item_id, addon_id?, ingredient_id, qty)          per Full portion; variants scale by recipe_factor
stock_moves(id, outlet_id, ingredient_id, qty ±, kind[opening|purchase|sale|reversal|wastage|count|transfer_in|transfer_out],
            unit_cost, ref_type, ref_id, reason, by, at)
suppliers(id, name, phone, gstin, active)
purchases(id, outlet_id, supplier_id, invoice_no, date, subtotal, tax, total, note, by)  purchase_lines(id, purchase_id, ingredient_id, qty, unit_cost, amount)
reservations(id, outlet_id, customer_id?, name, phone, party_size, at, table_id?, status[booked|seated|no_show|cancelled], notes, source, created_by)
waitlist(id, outlet_id, name, phone, party_size, quoted_min, status[waiting|notified|seated|left], created_at, seated_at)
attendance(id, user_id, outlet_id, date, clock_in, clock_out, late_min, note)  UNIQUE(user_id, date)
roster(id, user_id, date, shift_id)  UNIQUE(user_id, date)
reviews(id, outlet_id, platform, rating, author, text, at, reply, replied_at)
audit_log(id, at, user_id, user_name, action, entity, entity_id, details jsonb, ip)
ai_interactions(id, feature, engine[rules|llm], input_ref, output, latency_ms, user_id, at)
```

### Business rules (unit-tested)

- **Business date** = IST date of (now − cut-off hours) (default 04:00), so a 1:30 AM bill belongs to the previous day. Financial year from the business date.
- **KOT numbers** per outlet per business date from an atomic counter (`INSERT … ON CONFLICT DO UPDATE … RETURNING`) and a unique index as a second guard. Order tokens likewise.
- **Bill numbers** `PREFIX/YY-YY/NNNNN` (≤ 16 chars) per outlet per FY, assigned when the bill is generated; re-billing a reopened order reuses the same bill row and number (no gaps); void keeps the number.
- **One running order per table**: partial unique index; opening a table that another device just opened returns "Table just taken" (no duplicate orders, race-tested).
- **KOT routing**: each item goes to its station (`item.station_code` → `category.station_code` → outlet default station); one KOT per station per send. Cancelling a sent item prints a cancel KOT for that station.
- **Stock**: firing a KOT deducts ingredients = qty × variant factor × recipe (+ add-on recipes) with an atomic `UPDATE stock SET qty = qty − x` (race-tested); cancel before the kitchen starts reverses it; cancel after start is logged as **wastage** (reason). Stock may go negative unless the outlet blocks it (setting); negatives are flagged.
- **Bill maths** (`lib/billing-math.ts`, pure): line amounts → bill discount allocated pro-rata → per tax group: exclusive `tax = round(taxable × rate)`, inclusive `taxable = round(gross / (1 + Σrates))`; components (CGST/SGST) split with the last component taking the remainder; packing/delivery taxed at the default group; **service charge only when the guest opted in**, shown separately with its own GST line; optional round-off to the rupee. Composition/unregistered schemes print a bill of supply without tax lines; aggregator orders use **eco_9_5** (no tax lines, "GST paid by e-commerce operator u/s 9(5)").
- **Discounts**: reason required; cashier ≤ `cashierMaxDiscountPct`; above needs manager/owner; complimentary (NC) items need manager + reason.
- **Payments**: bill row locked (`FOR UPDATE`); tender may be split across modes; settle only when paid = total; `due` mode needs a customer and adds to their balance; cash change shown, not stored as payment.
- **Settle**: order → settled, table freed (optionally to "cleaning"), loyalty earned on the paid amount (not on `due`), customer visits/spend updated.
- **Day close**: blocked while orders are open/billed for that business date (owner may force with note); expected cash = float + cash payments − cash refunds + cash in − cash out; variance recorded; after close no new payments for that date; owner can reopen.
- **Aggregator**: idempotent by (platform, external_id); accept before `accept_by` (default 240 s) else auto-reject (evaluated lazily on read); accept creates an `online` order, fires KOTs and an eco_9_5 bill settled to mode `online`; ready → picked up → delivered.
- **QR ordering**: table token = table id + HMAC; guest orders arrive as `pending` (or straight to KOT if `qrAutoAccept`); staff accept → items added to the table's running order (opened if free) and KOT fired; rate-limited per IP and per table; guests never see other tables' data.
- **Loyalty**: earn `earnPer100` points per ₹100 paid; redeem in multiples, value `pointValuePaise`, max `maxRedeemPct` of the bill, applied before tax.

## 4. Pages

Staff (sidebar layout, outlet switcher, role-filtered menu):
`/dashboard` · `/floor` (live floor plan, table actions, requests) · `/pos` (cashier POS) · `/captain` (phone app: tables → `/captain/t/[tableId]` order screen) · `/orders` (running + history) and `/orders/[id]` (items, KOTs, bills, move/merge/split, cancel, NC) · `/bills/[id]` (+ `/print/bill/[id]`, `/print/kot/[id]` 58/80 mm) · `/kds` (station display) · `/online` (Swiggy/Zomato simulated queue + QR orders) · `/day-close` · `/menu` (+ `/menu/[id]` variants, add-ons, recipe, outlet availability) · `/inventory` (stock, purchases, wastage, counts, transfers, suppliers, ingredients) · `/customers` (+ `/[id]`) · `/reservations` (bookings + waitlist) · `/staff` (users, roster, attendance) · `/clock` (self clock-in) · `/reports` (+ CSV) · `/ai` (forecast & prep, menu engineering, anomalies, reorder, review replies, ask your data) · `/settings` (brand, outlets, floors & tables, stations & printers, taxes, billing rules, loyalty, aggregators, reasons, shifts, AI, roles matrix) · `/audit` · `/account`.

Public: `/login` · `/q/[token]` (QR menu + table ordering + call waiter/request bill) · `/api/health` · `/api/aggregator/webhook` (HMAC-signed, simulated platforms).

## 5. AI features (no paid LLM required)

| Feature | Built-in engine (always on) | Optional LLM (only with `AI_*` env vars) |
|---|---|---|
| Demand forecast & prep list | Per item: weighted same-weekday average of the last 8 weeks × recent trend (last 14 vs previous 14 days, capped 0.8-1.25) → tomorrow's quantities with a buffer; prep list by station; ingredient needs via recipes; confidence from variability | — |
| Menu engineering | Kasavana-Smith per category: menu mix ≥ 70% of fair share = popular; CM ≥ weighted average CM = profitable → Star/Plowhorse/Puzzle/Dog with a concrete action | Narrative summary |
| Anomaly alerts | Per staff member over 30 days: void rate, cancel-after-KOT value, discount % of sales, bill reopenings, reprints; robust outliers (median + 3·MAD, with minimum absolute floors) + rule events (void after print, discount above limit, cash variance, NC without manager) | — |
| Reorder suggestions | Forecast daily usage from recipes × item forecast (fallback: 14-day actual consumption) → `need = usage × (lead days + cover days) + safety − stock`, rounded to pack size, grouped by supplier | — |
| Review reply drafts | Lexicon sentiment (English + Hinglish), aspect detection (taste, service, delivery time, temperature, quantity, price, hygiene, packaging), template assembly with apology/thanks and a concrete next step; never invents facts | Polished draft from the same facts |
| Ask your restaurant data | Intent matcher over aggregates (sales by period, top/bottom items, peak hours, food cost, covers, average bill, voids, discounts, low stock, best captain, channel mix) with the numbers shown | LLM answers using only an aggregated stats JSON (no names/phones) |

Every AI screen states which engine produced the result. With no LLM configured: *"No AI model is configured, so this uses the built-in statistical engine."* Every LLM call is logged in `ai_interactions`.

## 6. Security & privacy
bcrypt, httpOnly SameSite cookies, revocable sessions, lockout, rate limits (login, QR orders, webhook), zod on every input, CSP/HSTS/frame-deny, HMAC on QR table tokens and webhooks, guest phone numbers never shown to other guests, audit details without personal data, RLS deny-all, no secrets in git, CSV formula-injection guard.

## 7. Test plan
- **Unit (Vitest)**: business date & FY, bill maths (exclusive/inclusive, multi-component, discounts allocation, service charge opt-in, round-off, composition, 9(5)), KOT routing, recipe deduction maths, loyalty, permissions, forecast, menu engineering, anomalies, reorder, review sentiment, ask-data intents, QR token signing, webhook signature. Domain tests on PGlite: open/move/merge/split, KOT fire & cancel (stock reversal, wastage), billing/settle/void/reopen, discount limits, day close lock, aggregator accept/auto-reject idempotency, QR accept, reservations/waitlist, attendance.
- **True-parallel races on real Postgres (Docker locally, service container in CI)**: 40 parallel KOT numbers, 40 parallel bill numbers (unique, gap-free), 10 devices opening the last free table (exactly one order), 20 parallel KOT fires on one ingredient (exact deduction), parallel payments never exceed the bill, duplicate webhook deliveries create one order.
- **E2E (Playwright)**: desktop (roles, POS dine-in → KOT → bill → settle UPI, takeaway, split/merge, KDS bump, aggregator accept → ready, inventory purchase + wastage, menu 86, reservations → seat, reports/AI/settings) and a **phone viewport (Pixel 7)** for the captain app and the QR menu (guest order → staff accept → KDS).
- **CI**: lint, typecheck, unit + real-Postgres races, migrate + seed twice (idempotent), build, E2E against `next start` on the CI Postgres.
- **Production**: same E2E suite against the live URL (shared real DB), results in `docs/QA.md`.

## 8. Delivery phases
1 Finding ✓ → 2 Defining (this doc) → 3 Build (scaffold/schema → auth/shell → menu/floor/orders/KOT → POS/captain/KDS → billing/day close → online/QR → inventory → CRM/reservations/staff → reports/AI → settings/audit) → 4 Testing → 5 Bug hunt (`docs/QA.md`) → 6 Comparison (`docs/COMPARISON.md`) + gaps → 7 Re-test (CI green, E2E on production). Commit and push after every step.
