import { describe, expect, it } from "vitest";
import { allocate, computeBill, taxModeNote, type TaxGroup } from "@/lib/billing-math";
import { analyseReview, detectAnomalies, draftReviewReply, forecastItems, menuEngineering, parseIntent, parsePeriod, reorderSuggestions, type StaffSignal } from "@/lib/ai/engines";
import { csvCell } from "@/lib/csv";
import { formatINR, parseRupees, rupeesInWords } from "@/lib/money";
import { can, homeFor, PERMISSIONS } from "@/lib/permissions";
import { normalizePhone } from "@/lib/phone";
import { fmtQty } from "@/lib/qty";
import { billToken, signWebhook, tableToken, verifyBillToken, verifyTableToken, verifyWebhook } from "@/lib/sign";
import { addDays, businessDate, businessDayRange, financialYear, shortFY } from "@/lib/time";
import { upiLink } from "@/lib/upi";
import { ctaStake } from "@/lib/quick-actions";
import { computeNeeds } from "@/server/inventory-core";
import { routeStation } from "@/server/orders";
import { estimateWait } from "@/server/guests";
import { lateMinutes } from "@/server/staff";
import { taxModeFor } from "@/server/billing";

const GROUPS: TaxGroup[] = [
  { id: "gst5", name: "GST 5%", components: [{ label: "CGST", rateBp: 250 }, { label: "SGST", rateBp: 250 }] },
  { id: "gst18", name: "GST 18%", components: [{ label: "CGST", rateBp: 900 }, { label: "SGST", rateBp: 900 }] },
  { id: "nil", name: "Nil", components: [] },
];
const base = { discount: 0, mode: "gst" as const, inclusive: false, roundOff: false, taxGroups: GROUPS, defaultTaxGroupId: "gst5" };

describe("bill maths (GST)", () => {
  it("exclusive 5%: CGST + SGST 2.5% each, rounded per component", () => {
    const r = computeBill({ ...base, lines: [{ amount: 32900, taxGroupId: "gst5" }, { amount: 11000, taxGroupId: "gst5" }] });
    expect(r.subtotal).toBe(43900);
    expect(r.taxable).toBe(43900);
    expect(r.taxes).toEqual([
      { label: "CGST", rateBp: 250, amount: 1098 },
      { label: "SGST", rateBp: 250, amount: 1098 },
    ]);
    expect(r.total).toBe(43900 + 2196);
  });
  it("round-off to the rupee is reported separately", () => {
    const r = computeBill({ ...base, roundOff: true, lines: [{ amount: 43900, taxGroupId: "gst5" }] });
    expect(r.total).toBe(46100);
    expect(r.roundOff).toBe(46100 - 46096);
  });
  it("inclusive prices: tax extracted, total unchanged", () => {
    const r = computeBill({ ...base, inclusive: true, lines: [{ amount: 10500, taxGroupId: "gst5" }] });
    expect(r.total).toBe(10500);
    expect(r.taxable).toBe(10000);
    expect(r.taxTotal).toBe(500);
    expect(r.taxes.reduce((s, t) => s + t.amount, 0)).toBe(500);
  });
  it("discount is pre-tax and allocated pro-rata across tax groups", () => {
    const r = computeBill({ ...base, discount: 3000, lines: [{ amount: 20000, taxGroupId: "gst5" }, { amount: 10000, taxGroupId: "gst18" }] });
    expect(r.lineDiscounts).toEqual([2000, 1000]);
    expect(r.taxable).toBe(27000);
    expect(r.taxTotal).toBe(Math.round(18000 * 0.025) * 2 + Math.round(9000 * 0.09) * 2);
  });
  it("discount can never exceed the subtotal", () => {
    const r = computeBill({ ...base, discount: 999999, lines: [{ amount: 5000, taxGroupId: "gst5" }] });
    expect(r.discount).toBe(5000);
    expect(r.total).toBe(0);
  });
  it("service charge is opt-in, a separate line with its own GST (never folded into food GST)", () => {
    const off = computeBill({ ...base, lines: [{ amount: 100000, taxGroupId: "gst5" }] });
    expect(off.serviceCharge).toBe(0);
    const on = computeBill({ ...base, serviceChargeBp: 500, lines: [{ amount: 100000, taxGroupId: "gst5" }] });
    expect(on.serviceCharge).toBe(5000);
    expect(on.serviceTax).toBe(250);
    expect(on.taxTotal).toBe(off.taxTotal);
    expect(on.total).toBe(off.total + 5250);
  });
  it("composition / unregistered / 9(5) bills carry no tax lines", () => {
    for (const mode of ["composition", "unregistered", "eco_9_5"] as const) {
      const r = computeBill({ ...base, mode, lines: [{ amount: 50000, taxGroupId: "gst5" }] });
      expect(r.taxTotal).toBe(0);
      expect(r.total).toBe(50000);
      expect(taxModeNote(mode).length).toBeGreaterThan(10);
    }
    expect(taxModeNote("eco_9_5")).toContain("9(5)");
  });
  it("packing and delivery are taxed at the default group", () => {
    const r = computeBill({ ...base, packing: 2000, delivery: 3000, lines: [{ amount: 10000, taxGroupId: "nil" }] });
    expect(r.taxTotal).toBe(250);
  });
  it("aggregator orders are always 9(5); others follow the scheme", () => {
    expect(taxModeFor({ source: "swiggy" }, "regular")).toBe("eco_9_5");
    expect(taxModeFor({ source: "zomato" }, "composition")).toBe("eco_9_5");
    expect(taxModeFor({ source: "pos" }, "regular")).toBe("gst");
    expect(taxModeFor({ source: "captain" }, "composition")).toBe("composition");
  });
  it("allocate sums exactly and favours larger remainders", () => {
    for (const [t, w] of [[100, [1, 1, 1]], [7, [3, 2, 2]], [1, [5, 5]], [999, [1, 2, 3, 4]]] as [number, number[]][]) expect(allocate(t, w).reduce((a, b) => a + b, 0)).toBe(t);
    expect(allocate(0, [1, 2])).toEqual([0, 0]);
  });
});

describe("business day, financial year, formats", () => {
  it("bills after midnight belong to the previous business day (cut-off 04:00 IST)", () => {
    expect(businessDate(new Date("2026-11-30T19:30:00Z"), 4)).toBe("2026-11-30"); // 01:00 IST on 1 Dec
    expect(businessDate(new Date("2026-11-30T22:31:00Z"), 4)).toBe("2026-12-01"); // 04:01 IST
    expect(businessDate(new Date("2026-11-30T19:30:00Z"), 0)).toBe("2026-12-01");
    const [a, b] = businessDayRange("2026-12-01", 4);
    expect(a.toISOString()).toBe("2026-11-30T22:30:00.000Z");
    expect(b.getTime() - a.getTime()).toBe(86_400_000);
  });
  it("financial year flips on 1 April and bill numbers stay ≤ 16 chars", () => {
    expect(financialYear("2027-03-31")).toBe("2026-27");
    expect(financialYear("2027-04-01")).toBe("2027-28");
    expect(shortFY("2026-11-30")).toBe("26-27");
    expect(`SWN/${shortFY("2026-11-30")}/${String(42).padStart(5, "0")}`.length).toBeLessThanOrEqual(16);
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });
  it("money helpers", () => {
    expect(parseRupees("1,250.50")).toBe(125050);
    expect(parseRupees("12.345")).toBeNull();
    expect(parseRupees("-5")).toBeNull();
    expect(formatINR(12345600)).toBe("₹1,23,456");
    expect(rupeesInWords(46100)).toBe("Four Hundred Sixty One Rupees Only");
    expect(rupeesInWords(12345678)).toBe("One Lakh Twenty Three Thousand Four Hundred Fifty Six Rupees and Seventy Eight Paise Only");
    expect(fmtQty(0.25, "kg")).toBe("250 g");
    expect(fmtQty(3, "pc")).toBe("3 pc");
  });
  it("phones and UPI links", () => {
    expect(normalizePhone("+91 90000 12345")).toBe("9000012345");
    expect(normalizePhone("12345")).toBeNull();
    expect(upiLink({ vpa: "shop@okaxis", payee: "Shop", amountPaise: 46100, note: "Bill 1" })).toContain("am=461.00");
    expect(upiLink({ vpa: "bad", payee: "x", amountPaise: 100, note: "" })).toBeNull();
  });
  it("CSV cells neutralise formula injection", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell(12)).toBe("12");
  });
});

describe("permissions", () => {
  it("roles see the right homes and powers", () => {
    expect(homeFor("captain")).toBe("/captain");
    expect(homeFor("kitchen")).toBe("/kds");
    expect(can("captain", "orders.cancel_sent")).toBe(false);
    expect(can("manager", "orders.cancel_sent")).toBe(true);
    expect(can("cashier", "bills.discount_unlimited")).toBe(false);
    expect(can("kitchen", "bills.settle")).toBe(false);
    expect(can("inventory", "reports.view")).toBe(false);
    expect(can("manager", "audit.view")).toBe(false);
    expect(can("owner", "dayclose.reopen")).toBe(true);
    for (const roles of Object.values(PERMISSIONS)) expect(roles).toContain("owner" as never);
  });
});

describe("KOT routing and recipes", () => {
  const st = [
    { code: "KITCHEN", isDefault: true, active: true },
    { code: "TANDOOR", isDefault: false, active: true },
    { code: "BAR", isDefault: false, active: false },
  ];
  it("routes to the item's station, else the outlet default", () => {
    expect(routeStation("TANDOOR", st)).toBe("TANDOOR");
    expect(routeStation("CHINESE", st)).toBe("KITCHEN");
    expect(routeStation("BAR", st)).toBe("KITCHEN");
  });
  it("recipe needs scale by portion factor, quantity and add-ons", () => {
    const needs = computeNeeds(
      [
        { itemId: "pbm", recipeFactor: 0.55, addonIds: [], qty: 2 },
        { itemId: "pbm", recipeFactor: 1, addonIds: ["cheese"], qty: 1 },
      ],
      [
        { itemId: "pbm", addonId: null, ingredientId: "paneer", qty: 0.2 },
        { itemId: null, addonId: "cheese", ingredientId: "cheese-ing", qty: 0.03 },
      ],
    );
    expect(needs.get("paneer")).toBe(0.42);
    expect(needs.get("cheese-ing")).toBe(0.03);
  });
});

describe("signing", () => {
  it("table QR tokens verify and resist tampering", () => {
    const id = "0b4f0c6e-8c1b-4a59-9f4e-3d2a1b0c9e8d";
    const t = tableToken(id);
    expect(verifyTableToken(t)).toBe(id);
    expect(verifyTableToken(t.replace(/.$/, (c) => (c === "A" ? "B" : "A")))).toBeNull();
    expect(verifyTableToken(`${"1".repeat(36)}.abc`)).toBeNull();
    expect(verifyTableToken(t.replace(id, "0b4f0c6e-8c1b-4a59-9f4e-3d2a1b0c9e8e"))).toBeNull();
  });
  it("e-bill links are signed per bill and differ from table tokens", () => {
    const id = "0b4f0c6e-8c1b-4a59-9f4e-3d2a1b0c9e8d";
    expect(verifyBillToken(billToken(id))).toBe(id);
    expect(verifyBillToken(tableToken(id))).toBeNull();
    expect(verifyTableToken(billToken(id))).toBeNull();
  });
  it("webhook signatures", () => {
    const body = JSON.stringify({ a: 1 });
    expect(verifyWebhook(body, signWebhook(body))).toBe(true);
    expect(verifyWebhook(body + " ", signWebhook(body))).toBe(false);
    expect(verifyWebhook(body, null)).toBe(false);
    expect(verifyWebhook(body, "zz")).toBe(false);
  });
});

describe("AI engines (no LLM)", () => {
  it("forecast: same-weekday weighted average with trend cap and buffer", () => {
    const target = "2026-12-01"; // Tuesday
    const hist = [];
    for (let w = 1; w <= 8; w++) hist.push({ date: addDays(target, -7 * w), itemId: "naan", qty: 40 });
    for (let k = 1; k <= 28; k++) if (k % 7) hist.push({ date: addDays(target, -k), itemId: "naan", qty: 20 });
    const [f] = forecastItems(hist, target, { bufferPct: 10 });
    expect(f.itemId).toBe("naan");
    expect(f.forecast).toBe(40);
    expect(f.prep).toBe(44);
    expect(f.confidence).toBe("high");
  });
  it("forecast trend is capped at ±25%/−20%", () => {
    const target = "2026-12-01";
    const hist = [];
    for (let w = 1; w <= 8; w++) hist.push({ date: addDays(target, -7 * w), itemId: "x", qty: 10 });
    for (let k = 1; k <= 14; k++) hist.push({ date: addDays(target, -k), itemId: "x", qty: 100 });
    const [f] = forecastItems(hist, target);
    expect(f.trend).toBe(1.25);
  });
  it("menu engineering classifies with the 70% rule and average CM", () => {
    const rows = menuEngineering([
      { itemId: "a", name: "A", category: "C", qty: 100, revenue: 100 * 30000, cost: 100 * 6000 },
      { itemId: "b", name: "B", category: "C", qty: 100, revenue: 100 * 15000, cost: 100 * 9000 },
      { itemId: "c", name: "C", category: "C", qty: 10, revenue: 10 * 40000, cost: 10 * 8000 },
      { itemId: "d", name: "D", category: "C", qty: 10, revenue: 10 * 12000, cost: 10 * 8000 },
    ]);
    const cls = Object.fromEntries(rows.map((r) => [r.itemId, r.cls]));
    expect(cls).toEqual({ a: "star", b: "plowhorse", c: "puzzle", d: "dog" });
  });
  it("anomalies flag a captain who cancels after KOT far more than peers", () => {
    const mk = (id: string, cancelValue: number, discValue = 0): StaffSignal => ({ id, name: id, role: "captain", orders: 300, punched: 1_000_000, cancels: 10, cancelValue, ncValue: 0, discBills: 5, discValue, bills: 300, billedValue: 1_000_000, reopens: 0, reprints: 0, voids: 0 });
    const out = detectAnomalies([mk("a", 10000), mk("b", 12000), mk("c", 9000), mk("vikram", 95000)]);
    expect(out.map((a) => a.staffId)).toEqual(["vikram"]);
    expect(detectAnomalies([mk("a", 10000), mk("b", 11000)])).toEqual([]);
  });
  it("reorder suggests enough for lead time + cover, rounded to pack", () => {
    const [r] = reorderSuggestions([{ id: "p", name: "Paneer", unit: "kg", qty: 2, packSize: 1, leadDays: 1, parLevel: 20, reorderLevel: 6, costPerUnit: 38000, supplier: "Dairy", dailyUse: 10 }]);
    expect(r.suggest).toBe(34);
    expect(r.daysLeft).toBe(0.2);
    expect(reorderSuggestions([{ id: "x", name: "X", unit: "kg", qty: 100, packSize: 1, leadDays: 1, parLevel: 20, reorderLevel: 6, costPerUnit: 1, supplier: null, dailyUse: 1 }])).toEqual([]);
  });
  it("review sentiment (English + Hinglish) and grounded reply drafts", () => {
    expect(analyseReview("Mast khana, butter chicken zabardast!", 5).sentiment).toBe("positive");
    const neg = analyseReview("Order came cold and late. Waiter was rude.", 1);
    expect(neg.sentiment).toBe("negative");
    expect(neg.aspects).toEqual(expect.arrayContaining(["service", "delivery time", "temperature"]));
    const d = draftReviewReply({ text: "Order came cold and late.", rating: 2, author: "Sakshi N." }, "Kesar Kulhad Kitchen");
    expect(d.reply).toContain("Sakshi");
    expect(d.reply).not.toMatch(/discount|free|coupon|%/i);
  });
  it("ask-your-data understands intents and periods", () => {
    expect(parseIntent("What were sales yesterday?")).toBe("sales");
    expect(parseIntent("kal ki sales kitni thi")).toBe("sales");
    expect(parseIntent("which dishes are not selling")).toBe("worst_items");
    expect(parseIntent("busiest hours")).toBe("peak_hours");
    expect(parseIntent("food cost this month")).toBe("food_cost");
    expect(parseIntent("Swiggy vs Zomato")).toBe("channels");
    expect(parseIntent("tell me a joke")).toBe("unknown");
    expect(parsePeriod("sales yesterday", "2026-11-30")).toEqual({ label: "yesterday", from: "2026-11-29", to: "2026-11-29" });
    expect(parsePeriod("last month", "2026-11-30")).toEqual({ label: "last month", from: "2026-10-01", to: "2026-10-31" });
    expect(parsePeriod("last 7 days", "2026-11-30").from).toBe("2026-11-24");
    expect(parsePeriod("this week", "2026-11-30")).toEqual({ label: "this week", from: "2026-11-30", to: "2026-11-30" });
  });
});

describe("guests and staff helpers", () => {
  it("wait estimate uses fitting tables and the queue", () => {
    expect(estimateWait({ partySize: 4, occupied: [{ seats: 4, seatedMin: 40 }, { seats: 2, seatedMin: 45 }], queueAhead: 0 })).toBe(10);
    expect(estimateWait({ partySize: 10, occupied: [{ seats: 4, seatedMin: 10 }], queueAhead: 2 })).toBe(35);
  });
  it("late minutes respect the grace period", () => {
    expect(lateMinutes(new Date("2026-11-30T04:45:00Z"), "10:00", 10)).toBe(15); // 10:15 IST
    expect(lateMinutes(new Date("2026-11-30T04:38:00Z"), "10:00", 10)).toBe(0);
    expect(lateMinutes(new Date("2026-11-30T04:45:00Z"), null, 10)).toBe(0);
  });
});

describe("dashboard CTA stake", () => {
  it("New order shows real free-table counts and nothing when there is no floor", () => {
    expect(ctaStake("new-order", { tablesFree: 4, tablesTotal: 12 })).toBe("4 of 12 tables free");
    expect(ctaStake("new-order", { tablesFree: 0, tablesTotal: 8 })).toBe("No free tables (8 total)");
    expect(ctaStake("new-order", { tablesFree: 0, tablesTotal: 0 })).toBeNull();
  });
  it("other CTAs have no invented stake", () => {
    expect(ctaStake("floor", { tablesFree: 4, tablesTotal: 12 })).toBeNull();
    expect(ctaStake("day-close", { tablesFree: 4, tablesTotal: 12 })).toBeNull();
  });
});
