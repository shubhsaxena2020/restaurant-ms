# Restaurant MS: Phase 1 research (FINDING)

How Indian restaurants actually run, which rules a restaurant system must respect, and what the leading products do. Written for building **Restaurant MS** (project 3 of Shubh Saxena's roadmap, after Myra Clinic MS and Gym MS). Researched 30 Nov 2026. Sources are listed at the end of each section. Competitor facts come from their public pages, review sites and press. Nothing was tested inside their products.

> Tax and legal points below are working notes for building software, **not tax or legal advice**. Every rate and rule is a **setting** in the product, and the restaurant's CA should confirm them before go-live.

---

## 1. How Indian restaurants run

### 1.1 Formats

| Format | Typical size | Order flow | What the software must do well |
|---|---|---|---|
| **QSR** (quick service, e.g. chaat, rolls, momos, South Indian counter) | 0-30 seats, 1 counter | Customer orders at the counter → pays first → token number → kitchen → pickup call | One-screen fast POS, pay-first, token numbers, KOT straight to kitchen, takeaway packing charges, peak-hour speed |
| **Casual dining / family restaurant** (North Indian + Chinese, the Kanpur default) | 40-150 seats, 15-40 tables, often 2 floors/AC + non-AC | Captain takes order at table → KOT to kitchen stations (tandoor, curry, Chinese, beverages) → more KOTs as guests add → bill printed at table → pay (cash/UPI/card) → table cleared | Floor plan with live table status, captain app on phone, KOT routing by station, running orders per table, split/merge bills, table move, discounts with approval, service charge only if guest agrees |
| **Cloud kitchen** (delivery-only, often multi-brand from one kitchen) | 0 seats | Swiggy/Zomato order arrives on the partner app (or via an aggregator integrator) → accept within minutes → KOT → mark food ready → rider pickup | Single inbound queue for all platforms, accept/reject timers, prep-time tracking, per-platform menus/prices, reconciliation of payouts, item "snooze" (out of stock) |
| **Fine dining / bar** | 40-120 covers | Courses, seat-level ordering, liquor (state VAT, outside GST) | Course firing, seat numbers, separate tax groups for liquor |

Most single-owner Kanpur restaurants are a **hybrid**: dine-in + counter takeaway + Swiggy/Zomato + phone orders with own delivery boys. The demo brand in this project is that hybrid.

### 1.2 The order → KOT → bill flow (dine-in)

1. Guests seated; host/captain **opens the table** (covers/guest count). Table turns "occupied".
2. Captain punches items on a phone/tablet (or tells the cashier). Each **KOT (Kitchen Order Ticket)** is a numbered slip printed at the station that cooks it: tandoor items to the tandoor printer, gravies to the main kitchen, Chinese to the wok station, drinks to the beverage counter. KOT numbers run per outlet per day.
3. Additions are **new KOTs** on the same running order. Cancelling an item after its KOT needs a reason (and usually a manager) and prints a **cancellation KOT** so the kitchen stops. Voids after cooking are wastage and a classic leakage point.
4. Kitchen marks items ready (on a KDS or verbally); captain serves.
5. Guest asks for the bill → captain/cashier **prints the bill** (table turns "billed", amber). Discounts, loyalty, complimentary items happen here and often need manager approval.
6. Payment: cash, UPI (static or dynamic QR), card, or split across modes; sometimes **split bill** (by item, equally, by amount) or **merged tables**.
7. Table settled → free (some restaurants add a "cleaning" state).
8. **Day close / Z-report** at night: cash counted vs expected, card/UPI totals, voids, discounts, complimentary, KOTs without bills, and the business day rolls over (restaurants often operate past midnight, so "business date" ≠ calendar date).

Leakage points owners worry about (from Petpooja/Restroworks marketing and owner forums): KOTs never billed, items cancelled after cooking, discounts by staff without approval, bills reprinted/modified after printing, cash short at day close, stock pilferage. A good system makes each of these visible.

### 1.3 Aggregators (Swiggy / Zomato)

- Orders arrive on the platform's partner app/tablet, or through an **integrator** (UrbanPiper, Petpooja, Restroworks) that pushes them into the POS. UrbanPiper's Swiggy guide describes exactly that chain: customer orders on Swiggy → order sent to UrbanPiper → pushed to the POS or UrbanPiper Store Manager, with item snooze (out of stock) and price pushed back to Swiggy.
- The restaurant must **accept within a short window** (secondary sources report roughly 3-5 minutes; one Zomato help page reports auto-reject after 4 minutes). Then it marks **"Food ready"**; Swiggy measures prep time from order receipt to food-ready.
- Swiggy and Zomato have **no public API for independent restaurants**; integration needs partner status. This project therefore simulates the inbound queue (signed webhook + "simulate order" button) behind an interface that a real integrator could plug into later.
- Payouts arrive weekly net of commission, ads and GST on commission, which is why owners want **reconciliation** reports (orders vs payouts).

### 1.4 GST on restaurant service (as of Nov 2026)

| Situation | Rate | ITC | Who pays the GST to the government | Bill type |
|---|---|---|---|---|
| Standalone restaurant, dine-in or takeaway (not in "specified premises") | **5%** (2.5% CGST + 2.5% SGST) | **Not allowed** | Restaurant | Tax invoice |
| Restaurant in a hotel with any room unit priced above **₹7,500/day** ("specified premises") | 18% | Allowed | Restaurant | Tax invoice |
| Order through Swiggy/Zomato (e-commerce operator) | 5% | n/a | **The platform**, under **Section 9(5)** CGST Act, since **1 Jan 2022** | Restaurant does **not** charge GST to the platform for these supplies |
| Composition taxpayer (turnover ≤ ₹1.5 crore) | 5% of turnover paid by restaurant | No | Restaurant (from its own pocket) | **Bill of supply** marked *"composition taxable person, not eligible to collect tax on supplies"*; **cannot charge GST to customers** |
| Liquor | Outside GST (state VAT/excise) | n/a | Restaurant | Separate tax group |

Notes:
- **GST 2.0 (56th GST Council, 3 Sep 2025, effective 22 Sep 2025)** did **not change** the restaurant-service rate. It clarified that a standalone restaurant **cannot declare itself "specified premises"** to opt into 18% with ITC, so standalone restaurants stay at 5% without ITC. The same reform made 9(5) apply to platform **delivery fees** (18%, paid by the platform), which does not change the restaurant's own bill.
- Takeaway and own delivery are also "restaurant service" at 5%. Packing charges are part of the composite supply and taxed at the same rate.
- Service charge (if a guest voluntarily pays it) is part of the value of supply, so GST applies to it, but see 1.5 on how it may be shown.
- Invoice series: unique, consecutive, ≤ 16 characters, per financial year (Rule 46). Cancelled bills keep their number.
- **Design consequence**: tax rates and components live in **tax groups** in Settings (default "GST 5%" = CGST 2.5% + SGST 2.5%); the GST scheme (regular / composition / unregistered) is a setting; aggregator orders are billed with a "GST paid by e-commerce operator u/s 9(5)" note and no tax lines; reports split 9(5) sales from taxable sales (they go in different GSTR-1/3B tables).

Sources: [ClearTax: GST on food services](https://cleartax.in/s/impact-gst-food-services-restaurant-business) · [Business Today: 18% where room tariff > ₹7,500](https://www.businesstoday.in/personal-finance/tax/story/18-gst-hits-hotel-restaurants-where-room-tariff-exceeds-rs-7500-per-day-check-details-470411-2025-04-02) · [Taxmann: CBIC FAQs on specified premises](https://www.taxmann.com/post/blog/cbic-issued-faqs-to-explain-criteria-procedures-and-gst-implications-for-restaurant-services-supplied-at-specified-premises/) · [SCC Online: 56th GST Council](https://www.scconline.com/blog/post/2025/09/04/gst-council-56th-meeting-slab-reforms-tribunal-rollouts-2025/) · [TaxScan: 56th Council highlights](https://www.taxscan.in/top-stories/key-highlights-of-the-56th-gst-council-meeting-rate-rationalization-trade-facilitation-1432230) · [CBIC Circular 167/2021-GST (9(5) for restaurant services)](https://www.gstcouncil.gov.in/sites/default/files/2024-06/circular-167-2021-gst.pdf) · [ClearTax: 9(5) notified services](https://cleartax.in/s/gst-on-notified-services-ecommerce-operators-95) · [Tally: dine-in vs takeaway vs delivery apps](https://tallysolutions.com/gst/gst-on-restaurant-services-dine-in-vs-takeaway-vs-delivery-apps/) · [YourStory: delivery fees under 9(5), Sep 2025](https://yourstory.com/2025/09/gst-ruling-puts-delivery-fees-of-swiggy-zomato-under-new-tax) · [ClearTax: composition scheme for restaurants](https://cleartax.in/s/gst-composition-scheme-restaurants) · [GST Council flyer: composition levy](https://www.gstcouncil.gov.in/sites/default/files/e-version-gst-flyers/composition-levy-scheme.pdf)

### 1.5 Service charge (CCPA)

- **CCPA guidelines of 4 July 2022** (F.No. J-25/57/2022-CCPA): no hotel/restaurant may add service charge **automatically or by default**; it may not be collected under any other name; the guest must be told it is **voluntary**; it **shall not be collected by adding it to the food bill and levying GST on the total**; guests can ask for removal and complain on the National Consumer Helpline.
- **Delhi High Court, 28 Mar 2025** (Justice Prathiba M. Singh, NRAI & FHRAI v. Union of India): upheld the guidelines, held mandatory service charge an unfair trade practice, costs of ₹1 lakh on each petitioner. The **Division Bench** admitted the associations' appeals but **refused interim relief**, so the single-judge ruling operates.
- **Design consequence**: service charge is **off by default**. If the owner enables it, it is **never pre-applied**: the cashier adds it only when the guest agrees ("Guest opted to pay service charge"), it prints as a separate voluntary line below the tax lines, and its own GST is computed separately (not by adding it to the food bill). Every addition is audited. Settings show the CCPA note.

Sources: [CCPA guidelines PDF (consumeraffairs.nic.in)](https://consumeraffairs.nic.in/sites/default/files/file-uploads/latestnews/Guidelines%20to%20prevent%20unfair%20trade%20practices%20and%20protection%20of%20Consumer%20Interest%20with%20regard%20to%20levy%20of%20service%20charge%20in%20hotels%20and%20restaurants.pdf) · [SCC Online: CCPA issues guidelines (5 Jul 2022)](https://www.scconline.com/blog/post/2022/07/05/ccpa-issues-guidelines-to-prohibit-automatic-levy-of-service-charge-in-hotels-and-restaurants/) · [Delhi HC judgment text, W.P.(C) 10683/2022, 28.03.2025](https://delhihighcourt.nic.in/app/showFileJudgment/PMS28032025CW106832022_170351.txt) · [Bar & Bench](https://www.barandbench.com/news/litigation/restaurants-cant-levy-mandatory-service-charge-in-food-bills-delhi-high-court) · [Khaitan & Co analysis](https://khaitanco.com/thought-leadership/DHC-validates-CCPA%E2%80%99s-Guidelines-which-prohibit-mandatory-levy-of-a-Service-Charge-by-a-Restaurant-or-Hotel) · [Bar & Bench: Division Bench clarification](https://www.barandbench.com/news/restaurants-and-hotels-cannot-levy-mandatory-service-charge-delhi-high-court-clarifies)

### 1.6 FSSAI

- FSSAI order (8 Jun 2021): every food business must print its **14-digit FSSAI licence/registration number on bills, cash memos and receipts**, enforced from **1 Oct 2021**.
- Restaurants must keep the **Food Safety Display Board** visibly displayed; a 2025 FSSAI direction asks outlets to display the licence with a QR code for the *Food Safety Connect* app at the entrance/billing counter, and e-commerce entities to show the FSSAI number on every receipt.
- **Design consequence**: each outlet has an FSSAI number in Settings; it prints on every bill and KOT footer, and on the QR menu. The licence expiry date is tracked with a dashboard alert 60 days before.

Sources: [FSSAI order, licence number on invoices](https://mail.fssai.gov.in/upload/advisories/2021/10/6156936ac80bbOrder_License_Number_Print_01_10_2021.pdf) · [TaxGuru summary](https://taxguru.in/corporate-law/fssai-food-businesses-mention-license-no-invoices-w-e-f-1st-october-2021.html) · [S.S. Rana](https://ssrana.in/articles/fssai-license-no-mandatory-receipts-restaurants/) · [Business Standard: FSSAI QR display, Aug 2025](https://www.business-standard.com/india-news/fssai-qr-code-mandate-at-eateries-food-safety-connect-app-launch-125080101765_1.html)

### 1.7 Recipes (BOM), inventory and wastage

- A **recipe/BOM** maps each menu item (and variant: half/full) to raw-material quantities (e.g. Paneer Butter Masala Full = 200 g paneer, 120 g makhani gravy base, 20 g butter, 15 ml cream). Gravies are often **semi-finished** items made in batches.
- **Theoretical consumption** = Σ(items sold × recipe). **Actual consumption** = opening stock + purchases − closing stock. The gap is wastage, spoilage, over-portioning or pilferage. Vendor guidance: a gap under ~2 percentage points of food cost is normal; above 3-4 points needs investigation.
- **Food cost %** benchmarks quoted for India: roughly **28-35%** (QSR 25-30%, casual dining 28-32%, fine dining 30-35%+). These are vendor figures, not audited surveys.
- Owners need: purchase entries (with supplier, invoice no., GST paid, which is a cost since restaurants at 5% get no ITC), wastage log with reasons, low-stock/par alerts, physical stock counts with variance, and inter-outlet transfers.
- **Design consequence**: auto-deduct stock by recipe when a KOT is fired (food is committed to cooking); reverse if the item is cancelled before the kitchen starts it; cancellation after cooking is logged as wastage with reason. Stock may go negative (service never blocked) but negative stock is flagged. Food cost % shown as theoretical (recipe) cost vs sales, plus actual vs theoretical after a stock count.

Sources: [Petpooja food cost calculator (India benchmarks)](https://blog.petpooja.com/templates-checklist/food-cost-calculator/) · [Petpooja: kitchen metrics](https://blog.petpooja.com/operations-workflows/kitchen-success-metrics-every-restaurant-should-track/) · [Supy: food cost %](https://supy.io/blog/learn-food-cost-percentage) · [Patron Accounting: food cost % for restaurants](https://www.patronaccounting.com/blog/food-cost-percentage-restaurants)

### 1.8 Staff, shifts and day close

- Typical casual-dining staff: owner, manager, cashier (often the owner's relative), 4-10 captains/stewards, head cook + cooks per station, helpers, a store/inventory person, delivery boys. High attrition; many staff have no email, only a phone.
- Two shifts (e.g. 10:00-16:00, 16:00-23:30) or one long split shift; weekly off rotation. Attendance is a register or biometric. Owners want attendance + late marks + hours for salary.
- **Day close**: count cash (denominations), compare with expected cash (cash sales − cash refunds + float − payouts/petty cash), note variance, lock the day, print Z-report. Business day may cross midnight (configurable cut-off, e.g. 4 AM).

### 1.9 Menu engineering (for the AI features)

Kasavana & Smith (1982) plot each item by **popularity** (menu mix %) and **contribution margin** (price − food cost): **Stars** (high/high: protect, feature), **Plowhorses** (popular, low margin: re-cost, re-portion, small price rise), **Puzzles** (profitable, unpopular: reposition, rename, promote), **Dogs** (low/low: remove or replace). The classic popularity cut-off is 70% of a fair share (0.7 × 1/number of items in the category); the margin cut-off is the weighted average CM. Implemented exactly that way here, per category.

Sources: [Kasavana & Smith method, FIU Hospitality Review](https://digitalcommons.fiu.edu/record/17973/files/V13n195e.pdf) · [Toast: menu engineering matrix](https://pos.toasttab.com/blog/on-the-line/menu-engineering-matrix) · [Meez: menu engineering matrix](https://www.getmeez.com/blog/menu-engineering-matrix)

---

## 2. Competitors

| Product | Market | What it is known for | Pricing (public info) |
|---|---|---|---|
| **Petpooja** | India (largest SMB share) | POS + KOT, inventory with recipes, captain app, KDS, 150+ integrations incl. Swiggy/Zomato order relay and reconciliation, CRM, reports, payroll (Attendo) | Not published; reported ~₹10-12k/yr base, captain app + KDS + aggregator reconciliation in higher "Operations" tiers (~₹20-30k/yr); G2 lists ~$50-135/location/month |
| **Restroworks (ex-Posist)** | India + global chains | Enterprise multi-outlet POS, central kitchen, inventory, KDS, online ordering, analytics | Quote-based; listings show "from $200/yr" |
| **Rista** | India | POS, table + reservations management, WhatsApp e-bills, multi-brand invoicing | Quote-based (Basic/Premium) |
| **LimeTray** | India | POS + online ordering website + marketing/CRM; reviewers say POS good, inventory weak | Quote-based |
| **DotPe** | India | QR ordering & payments, digital catalogue, in-store ordering, micro-site shared on social | Quote / transaction-based |
| **UrbanPiper** | India + US | Aggregator integration hub (Swiggy/Zomato order relay, menu/price push, item snooze), "Prime" order manager; backed by Swiggy & Zomato | Quote-based |
| **Toast** | US | All-in-one: POS, KDS, handhelds, online ordering, payroll; restaurant-only focus | $0 starter, ~$69+/mo plans + processing; multi-year contracts reported |
| **Square for Restaurants** | US/AU/UK | Floor plans, course management, seat-level orders, KDS, bill splitting, month-to-month | Free plan, Plus/Premium paid tiers + 2.6% + 15¢ processing |

Common gaps in Indian SMB tools (from reviews): steep pricing for add-ons (captain app, KDS, inventory are upsells), weak inventory, slow support, little insight beyond reports, aggregator reconciliation that needs manual work.

Sources: [Petpooja pricing page](https://petpooja.com/pricing) · [G2: Petpooja pricing](https://www.g2.com/products/petpooja-poss/pricing) · [eChai: Petpooja plans](https://echai.ventures/d2c/from/petpooja-com) · [DineOpen: Petpooja pricing 2026](https://www.dineopen.com/blog/petpooja-pricing-plans-2026.html) · [Capterra: Restroworks](https://www.capterra.com/p/142877/Restroworks/) · [GetApp: Restroworks](https://www.getapp.com/retail-consumer-services-software/a/restroworks) · [GetApp: Rista](https://www.getapp.com/retail-consumer-services-software/a/rista/) · [Capterra: Restroworks vs LimeTray](https://www.capterra.in/compare/142877/161232/Restroworks/vs/point-by-limetray) · [UrbanPiper Swiggy guide](https://help.urbanpiper.com/ordering-channels/swiggy/getting-started) · [UrbanPiper product updates](https://www.urbanpiper.com/blog/september-2024-product-updates-whats-new-in-our-restaurant-tech-platform) · [KrASIA: DotPe](https://kr-asia.com/dotpe-challenges-zomato-and-swiggy-with-fb-enterprise-tools-startup-stories) · [NerdWallet: Toast review](https://www.nerdwallet.com/business/software/reviews/toast-pos) · [NerdWallet: Square for Restaurants](https://www.nerdwallet.com/reviews/small-business/square-for-restaurants) · [Chowly: Toast vs Square](https://chowly.com/resources/blogs/toast-vs-square-for-restaurants/) · [Swiggy partner FAQ](https://partner.swiggy.com/PartnerFAQ) · [Sapaad: Zomato auto-reject](https://www-dr.sapaad.com/knowledge-base/how-do-i-disable-or-modify-the-auto-reject-feature-for-zomato-orders/) · [Zomato/Eternal online ordering policy](https://www.eternal.com/policies/online-ordering/)

---

## 3. What this means for Restaurant MS (inputs to the plan)

1. **Every rule is a setting**: tax groups, GST scheme, service-charge option (off), packing charges, business-day cut-off, discount limits per role, KOT/bill numbering formats, printers/stations, floors/tables, branding.
2. **Race-safe numbering** for KOTs (per outlet per business day) and bills (per outlet per FY, consecutive, ≤ 16 chars), and a hard guarantee of **one running order per table**.
3. **Leakage controls** as first-class features: void/cancel reasons, approval limits, audit log, KOT-without-bill report, reprint counts, cash variance, plus the AI anomaly detector over the same data.
4. **Aggregator queue** with accept timers and food-ready, billed under 9(5) without GST lines, and payout reconciliation.
5. **Phone-first captain app** and **QR table ordering**, since captains carry phones, not tablets.
6. **Free to run**: Vercel + Supabase free tiers, browser printing (58/80 mm) instead of paid print services, WhatsApp click-to-chat instead of the paid API, and AI that works without any paid model.
