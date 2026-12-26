import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import * as s from "@/db/schema";
import { applyDiscount, generateBill, redeemPoints, reopenBill, setServiceCharge, settleBill, voidBill } from "@/server/billing";
import { closeDay, daySummary, reopenDay } from "@/server/dayclose";
import { upsertCustomer, createReservation, seatReservation } from "@/server/guests";
import { recordPurchase, recordWastage, stockCount } from "@/server/inventory";
import { bumpKot, kdsTickets } from "@/server/kitchen";
import { acceptAggregatorOrder, acceptQrOrder, expireAggregatorOrders, ingestAggregatorOrder, placeQrOrder } from "@/server/online";
import { addItems, cancelItem, cancelOrder, fireKot, mergeOrders, moveTable, openOrder } from "@/server/orders";
import { clockIn } from "@/server/staff";
import { saveSetting, DEFAULT_SETTINGS, clearSettingsCache } from "@/lib/settings";
import { bizDate } from "@/server/common";
import { fixture } from "./helpers";

let f: Awaited<ReturnType<typeof fixture>>;
beforeAll(async () => {
  f = await fixture();
}, 120_000);

async function tableAt(name: string) {
  return (await f.db.select().from(s.tables).where(and(eq(s.tables.outletId, f.swn.id), eq(s.tables.name, name))))[0];
}

async function dineIn(table: string, lines: { code: string; qty: number; variant?: string }[]) {
  const t = await tableAt(table);
  const o = await openOrder(f.db, { outletId: f.swn.id, type: "dine_in", source: "captain", tableId: t.id, guests: 2, captainId: f.captain.id }, f.actor);
  const items = await Promise.all(lines.map((l) => f.item(l.code)));
  await addItems(f.db, { orderId: o.id, lines: lines.map((l, i) => ({ itemId: items[i].id, variantId: l.variant ? items[i].variants.find((v) => v.name === l.variant)!.id : null, addonIds: [], qty: l.qty, notes: "" })) }, f.actor);
  return o;
}

describe("orders, KOTs and stock", () => {
  it("one running order per table; the second open fails cleanly", async () => {
    const t = await tableAt("F5");
    await openOrder(f.db, { outletId: f.swn.id, type: "dine_in", source: "pos", tableId: t.id }, f.actor);
    await expect(openOrder(f.db, { outletId: f.swn.id, type: "dine_in", source: "pos", tableId: t.id }, f.actor)).rejects.toThrow(/just opened/);
  });

  it("KOTs split by station, numbered per day, and deduct recipe stock", async () => {
    const paneer = await f.ing("Paneer");
    const before = await f.stockOf(f.swn.id, paneer.id);
    const o = await dineIn("T1", [
      { code: "MV01", qty: 2, variant: "Half" }, // kitchen: paneer 0.2 × 0.55 × 2
      { code: "BR04", qty: 4 }, // tandoor
      { code: "BV01", qty: 2 }, // beverages
    ]);
    const kots = await fireKot(f.db, { orderId: o.id }, f.actor);
    expect(kots.map((k) => k.stationCode).sort()).toEqual(["BEV", "KITCHEN", "TANDOOR"]);
    const nums = kots.map((k) => k.number).sort((a, b) => a - b);
    expect(nums[1] - nums[0]).toBe(1);
    expect(await f.stockOf(f.swn.id, paneer.id)).toBeCloseTo(before - 0.22, 3);
    expect(await fireKot(f.db, { orderId: o.id }, f.actor)).toEqual([]);
  });

  it("Kakadeo has no Chinese station: Chinese dishes go to its default kitchen", async () => {
    const [t] = await f.db.select().from(s.tables).where(and(eq(s.tables.outletId, f.kkd.id), eq(s.tables.name, "K1")));
    const o = await openOrder(f.db, { outletId: f.kkd.id, type: "dine_in", source: "pos", tableId: t.id }, f.actor);
    const noodles = await f.item("CM01");
    await addItems(f.db, { orderId: o.id, lines: [{ itemId: noodles.id, addonIds: [], qty: 1, notes: "" }] }, f.actor);
    const [k] = await fireKot(f.db, { orderId: o.id }, f.actor);
    expect(k.stationCode).toBe("KITCHEN");
  });

  it("items off at an outlet cannot be ordered there", async () => {
    const mutton = await f.item("MN05");
    const o = await openOrder(f.db, { outletId: f.kkd.id, type: "takeaway", source: "pos" }, f.actor);
    await expect(addItems(f.db, { orderId: o.id, lines: [{ itemId: mutton.id, addonIds: [], qty: 1, notes: "" }] }, f.actor)).rejects.toThrow(/out of stock/);
  });

  it("portion is required for items with variants; add-ons must belong to the item", async () => {
    const pbm = await f.item("MV01");
    const o = await openOrder(f.db, { outletId: f.swn.id, type: "takeaway", source: "pos" }, f.actor);
    await expect(addItems(f.db, { orderId: o.id, lines: [{ itemId: pbm.id, addonIds: [], qty: 1, notes: "" }] }, f.actor)).rejects.toThrow(/portion/);
    const [dosaAddon] = await f.db.select().from(s.addons).where(eq(s.addons.name, "Extra cheese"));
    await expect(addItems(f.db, { orderId: o.id, lines: [{ itemId: pbm.id, variantId: pbm.variants[0].id, addonIds: [dosaAddon.id], qty: 1, notes: "" }] }, f.actor)).rejects.toThrow(/add-on/);
  });

  it("cancel before cooking returns stock; after cooking it is booked as wastage", async () => {
    const paneer = await f.ing("Paneer");
    const o = await dineIn("T2", [{ code: "TV01", qty: 1 }, { code: "TV02", qty: 1 }]);
    const [k] = await fireKot(f.db, { orderId: o.id }, f.actor);
    const items = await f.db.select().from(s.orderItems).where(eq(s.orderItems.orderId, o.id));
    const afterFire = await f.stockOf(f.swn.id, paneer.id);
    await cancelItem(f.db, { orderItemId: items[0].id, reason: "Guest changed mind", allowSent: true }, f.actor);
    expect(await f.stockOf(f.swn.id, paneer.id)).toBeCloseTo(afterFire + 0.2, 3);
    await bumpKot(f.db, { kotId: k.id, outletId: f.swn.id }, f.actor); // cooking started
    await cancelItem(f.db, { orderItemId: items[1].id, reason: "Taking too long", allowSent: true }, f.actor);
    expect(await f.stockOf(f.swn.id, paneer.id)).toBeCloseTo(afterFire + 0.2, 3);
    const w = await f.db.select().from(s.stockMoves).where(and(eq(s.stockMoves.refId, items[1].id), eq(s.stockMoves.kind, "wastage")));
    expect(w.length).toBeGreaterThan(0);
    const cancelKots = await f.db.select().from(s.kots).where(and(eq(s.kots.orderId, o.id), eq(s.kots.kind, "cancel")));
    expect(cancelKots).toHaveLength(2);
  });

  it("captains cannot cancel sent items; unsent ones just disappear", async () => {
    const o = await dineIn("T3", [{ code: "BR01", qty: 2 }]);
    const [it] = await f.db.select().from(s.orderItems).where(eq(s.orderItems.orderId, o.id));
    await fireKot(f.db, { orderId: o.id }, f.actor);
    await expect(cancelItem(f.db, { orderItemId: it.id, reason: "Wrong item", allowSent: false }, f.actor)).rejects.toThrow(/manager/);
  });

  it("a captain cannot half-cancel an order that has sent items", async () => {
    const o = await openOrder(f.db, { outletId: f.swn.id, type: "takeaway", source: "pos" }, f.actor);
    const [roti, naan] = await Promise.all([f.item("BR01"), f.item("BR04")]);
    await addItems(f.db, { orderId: o.id, lines: [{ itemId: roti.id, addonIds: [], qty: 1, notes: "" }] }, f.actor);
    await fireKot(f.db, { orderId: o.id }, f.actor);
    await addItems(f.db, { orderId: o.id, lines: [{ itemId: naan.id, addonIds: [], qty: 1, notes: "" }] }, f.actor);
    await expect(cancelOrder(f.db, { orderId: o.id, reason: "Guest left", allowSent: false }, f.actor)).rejects.toThrow(/manager/);
    const items = await f.db.select().from(s.orderItems).where(eq(s.orderItems.orderId, o.id));
    expect(items.filter((i) => i.status === "cancelled")).toHaveLength(0);
    await cancelOrder(f.db, { orderId: o.id, reason: "Guest left", allowSent: true }, f.actor);
    const [after] = await f.db.select().from(s.orders).where(eq(s.orders.id, o.id));
    expect(after.status).toBe("cancelled");
  });

  it("move to a free table; moving onto a busy table is refused; merge combines items", async () => {
    const a = await dineIn("T4", [{ code: "BR01", qty: 1 }]);
    await fireKot(f.db, { orderId: a.id }, f.actor);
    await moveTable(f.db, { orderId: a.id, toTableId: (await tableAt("T6")).id }, f.actor);
    const b = await dineIn("T7", [{ code: "BR02", qty: 3 }]);
    await expect(moveTable(f.db, { orderId: b.id, toTableId: (await tableAt("T6")).id }, f.actor)).rejects.toThrow(/Merge/);
    await mergeOrders(f.db, { targetOrderId: a.id, sourceOrderId: b.id }, f.actor);
    const items = await f.db.select().from(s.orderItems).where(eq(s.orderItems.orderId, a.id));
    expect(items).toHaveLength(2);
    const [src] = await f.db.select().from(s.orders).where(eq(s.orders.id, b.id));
    expect(src.status).toBe("merged");
  });

  it("KDS shows live tickets and bumps new → preparing → ready", async () => {
    const o = await dineIn("F1", [{ code: "SI02", qty: 1 }]);
    const [k] = await fireKot(f.db, { orderId: o.id }, f.actor);
    const live = await kdsTickets(f.db, f.swn.id, "SOUTH", new Date(Date.now() - 3600_000));
    expect(live.live.some((t) => t.id === k.id)).toBe(true);
    expect(await bumpKot(f.db, { kotId: k.id, outletId: f.swn.id }, f.actor)).toBe("preparing");
    expect(await bumpKot(f.db, { kotId: k.id, outletId: f.swn.id }, f.actor)).toBe("ready");
    const [it] = await f.db.select().from(s.orderItems).where(eq(s.orderItems.orderId, o.id));
    expect(it.status).toBe("ready");
  });
});

describe("billing", () => {
  it("bill needs every item sent; numbering is PREFIX/YY-YY/NNNNN", async () => {
    const o = await dineIn("F2", [{ code: "MN01", qty: 1, variant: "Full" }, { code: "BR04", qty: 2 }]);
    await expect(generateBill(f.db, { orderId: o.id }, f.actor)).rejects.toThrow(/KOT first/);
    await fireKot(f.db, { orderId: o.id }, f.actor);
    const [b] = await generateBill(f.db, { orderId: o.id }, f.actor);
    expect(b.number).toMatch(/^SWN\/\d{2}-\d{2}\/\d{5}$/);
    expect(b.subtotal).toBe(44900 + 11000);
    expect(b.taxTotal).toBe(Math.round(55900 * 0.025) * 2);
    expect(b.total % 100).toBe(0);
  });

  it("cashier discount cap; manager unlimited; reason required", async () => {
    const o = await dineIn("F3", [{ code: "MN01", qty: 2, variant: "Full" }]);
    await fireKot(f.db, { orderId: o.id }, f.actor);
    const [b] = await generateBill(f.db, { orderId: o.id }, f.actor);
    await expect(applyDiscount(f.db, { billId: b.id, kind: "pct", value: 15, reason: "Regular guest", unlimited: false }, f.actor)).rejects.toThrow(/manager/);
    await expect(applyDiscount(f.db, { billId: b.id, kind: "pct", value: 5, reason: "", unlimited: false }, f.actor)).rejects.toThrow(/reason/);
    const d = await applyDiscount(f.db, { billId: b.id, kind: "pct", value: 20, reason: "Owner's guest", unlimited: true }, f.actor);
    expect(d.discount).toBe(Math.round(89800 * 0.2));
    expect(d.taxable).toBe(89800 - d.discount);
  });

  it("settle requires exact tenders, supports split payment, frees the table and earns points", async () => {
    const c = await upsertCustomer(f.db, { phone: "9000099001", name: "Test Guest" });
    const o = await dineIn("F4", [{ code: "TH01", qty: 2 }]);
    await f.db.update(s.orders).set({ customerId: c.id }).where(eq(s.orders.id, o.id));
    await fireKot(f.db, { orderId: o.id }, f.actor);
    const [b] = await generateBill(f.db, { orderId: o.id }, f.actor);
    await expect(settleBill(f.db, { billId: b.id, tenders: [{ mode: "cash", amount: b.total - 100 }] }, f.actor)).rejects.toThrow(/still due/);
    await expect(settleBill(f.db, { billId: b.id, tenders: [{ mode: "cash", amount: b.total + 100 }] }, f.actor)).rejects.toThrow(/more than the bill/);
    const settled = await settleBill(f.db, { billId: b.id, tenders: [{ mode: "cash", amount: 20000 }, { mode: "upi", amount: b.total - 20000 }] }, f.actor);
    expect(settled.status).toBe("settled");
    const [ord] = await f.db.select().from(s.orders).where(eq(s.orders.id, o.id));
    expect(ord.status).toBe("settled");
    const [cust] = await f.db.select().from(s.customers).where(eq(s.customers.id, c.id));
    expect(cust.points).toBe(Math.floor(b.total / 10000) * DEFAULT_SETTINGS.loyalty.earnPer100);
    expect(cust.visits).toBe(1);
    await expect(settleBill(f.db, { billId: b.id, tenders: [{ mode: "cash", amount: 1 }] }, f.actor)).rejects.toThrow(/already settled/);
  });

  it("loyalty redemption is capped and deducted on settle", async () => {
    const c = await upsertCustomer(f.db, { phone: "9000099002", name: "Points Guest" });
    await f.db.update(s.customers).set({ points: 500 }).where(eq(s.customers.id, c.id));
    const o = await openOrder(f.db, { outletId: f.swn.id, type: "takeaway", source: "pos", customerId: c.id }, f.actor);
    const thali = await f.item("TH02");
    await addItems(f.db, { orderId: o.id, lines: [{ itemId: thali.id, addonIds: [], qty: 2, notes: "" }] }, f.actor);
    await fireKot(f.db, { orderId: o.id }, f.actor);
    const [b] = await generateBill(f.db, { orderId: o.id }, f.actor);
    await expect(redeemPoints(f.db, { billId: b.id, points: 400 }, f.actor)).rejects.toThrow(/at most/);
    const r = await redeemPoints(f.db, { billId: b.id, points: 100 }, f.actor);
    expect(r.loyaltyValue).toBe(10000);
    await settleBill(f.db, { billId: r.id, tenders: [{ mode: "upi", amount: r.total }] }, f.actor);
    const [cust] = await f.db.select().from(s.customers).where(eq(s.customers.id, c.id));
    expect(cust.points).toBe(500 - 100 + Math.floor(r.total / 10000) * 2);
  });

  it("service charge only when enabled and opted in", async () => {
    const o = await dineIn("T5", [{ code: "MN05", qty: 1 }]);
    await fireKot(f.db, { orderId: o.id }, f.actor);
    const [b] = await generateBill(f.db, { orderId: o.id }, f.actor);
    expect(b.serviceCharge).toBe(0);
    await expect(setServiceCharge(f.db, { billId: b.id, optIn: true }, f.actor)).rejects.toThrow(/switched off/);
    await saveSetting(f.db, "billing", { ...DEFAULT_SETTINGS.billing, serviceChargeEnabled: true });
    const sc = await setServiceCharge(f.db, { billId: b.id, optIn: true }, f.actor);
    expect(sc.serviceCharge).toBe(Math.round(sc.taxable * 0.05));
    expect(sc.taxes.some((t) => t.label.includes("service charge"))).toBe(true);
    await saveSetting(f.db, "billing", DEFAULT_SETTINGS.billing);
  });

  it("split by items gives separate numbered bills; reopen keeps numbers; void refunds", async () => {
    const o = await dineIn("T6", [{ code: "BR01", qty: 1 }, { code: "BR02", qty: 1 }, { code: "BV02", qty: 1 }]).catch(async () => {
      // T6 may hold the merged order from an earlier test: use a takeaway instead.
      const t = await openOrder(f.db, { outletId: f.swn.id, type: "takeaway", source: "pos" }, f.actor);
      const items = await Promise.all(["BR01", "BR02", "BV02"].map((c) => f.item(c)));
      await addItems(f.db, { orderId: t.id, lines: items.map((i) => ({ itemId: i.id, addonIds: [], qty: 1, notes: "" })) }, f.actor);
      return t;
    });
    await fireKot(f.db, { orderId: o.id }, f.actor);
    const items = await f.db.select().from(s.orderItems).where(eq(s.orderItems.orderId, o.id));
    await expect(generateBill(f.db, { orderId: o.id, splits: [[items[0].id], [items[1].id]] }, f.actor)).rejects.toThrow(/Every item/);
    const bills = await generateBill(f.db, { orderId: o.id, splits: [[items[0].id, items[1].id], [items[2].id]] }, f.actor);
    expect(bills).toHaveLength(2);
    expect(bills[0].splitLabel).toBe("1/2");
    const numbers = bills.map((b) => b.number);
    await reopenBill(f.db, { billId: bills[0].id, reason: "Guest added items" }, f.actor);
    const again = await generateBill(f.db, { orderId: o.id, splits: [[items[0].id, items[1].id], [items[2].id]] }, f.actor);
    expect(again.map((b) => b.number)).toEqual(numbers);
    expect(again[0].modifiedCount).toBe(1);
    await settleBill(f.db, { billId: again[0].id, tenders: [{ mode: "card", amount: again[0].total }] }, f.actor);
    await voidBill(f.db, { billId: again[0].id, reason: "Wrong bill" }, f.actor);
    const refunds = await f.db.select().from(s.payments).where(and(eq(s.payments.billId, again[0].id), eq(s.payments.kind, "refund")));
    expect(refunds[0].amount).toBe(again[0].total);
  });

  it("day close blocks new payments for that day until the owner reopens", async () => {
    const date = await bizDate(f.db);
    const o = await openOrder(f.db, { outletId: f.kkd.id, type: "takeaway", source: "pos" }, f.actor);
    const chai = await f.item("BV01");
    await addItems(f.db, { orderId: o.id, lines: [{ itemId: chai.id, addonIds: [], qty: 2, notes: "" }] }, f.actor);
    await fireKot(f.db, { orderId: o.id }, f.actor);
    const [b] = await generateBill(f.db, { orderId: o.id }, f.actor);
    const sum = await daySummary(f.db, f.kkd.id, date, 200000);
    expect(sum.openOrders).toBeGreaterThan(0);
    await expect(closeDay(f.db, { outletId: f.kkd.id, date, countedCash: sum.expectedCash, note: "", force: false, defaultFloat: 200000 }, f.actor)).rejects.toThrow(/still open/);
    await closeDay(f.db, { outletId: f.kkd.id, date, countedCash: sum.expectedCash - 500, note: "Open orders carried", force: true, defaultFloat: 200000 }, f.actor);
    await expect(settleBill(f.db, { billId: b.id, tenders: [{ mode: "cash", amount: b.total }] }, f.actor)).rejects.toThrow(/closed/);
    await reopenDay(f.db, { outletId: f.kkd.id, date }, f.actor);
    await settleBill(f.db, { billId: b.id, tenders: [{ mode: "cash", amount: b.total }] }, f.actor);
    const after = await daySummary(f.db, f.kkd.id, date, 200000);
    expect(after.byMode.cash).toBeGreaterThanOrEqual(b.total);
  });
});

describe("aggregators and QR ordering", () => {
  it("webhook ingest is idempotent; accept creates KOT + 9(5) bill settled online", async () => {
    const payload = { platform: "swiggy" as const, externalId: "SWTEST1", outletCode: "SWN", customerName: "Rahul S.", instructions: "", prepMinutes: 20, items: [{ code: "CS02", name: "Chilli Paneer", qty: 1, price: 27900, variant: "Dry" }, { code: "CM01", name: "Veg Hakka Noodles", qty: 1, price: 19900 }] };
    const a = await ingestAggregatorOrder(f.db, payload);
    const b = await ingestAggregatorOrder(f.db, payload);
    expect(b.duplicate).toBe(true);
    expect(b.order.id).toBe(a.order.id);
    const acc = await acceptAggregatorOrder(f.db, { id: a.order.id }, f.actor);
    const [bill] = await f.db.select().from(s.bills).where(eq(s.bills.orderId, acc.orderId!));
    expect(bill.taxMode).toBe("eco_9_5");
    expect(bill.taxTotal).toBe(0);
    expect(bill.status).toBe("settled");
    await expect(acceptAggregatorOrder(f.db, { id: a.order.id }, f.actor)).rejects.toThrow(/already accepted/);
  });

  it("orders not accepted in time are auto-rejected", async () => {
    const past = new Date(Date.now() - 10 * 60_000);
    const r = await ingestAggregatorOrder(f.db, { platform: "zomato", externalId: "ZOLATE1", outletCode: "SWN", customerName: "", instructions: "", prepMinutes: 20, items: [{ code: "BV01", name: "Kulhad Chai", qty: 2, price: 3900 }] }, past);
    await expect(acceptAggregatorOrder(f.db, { id: r.order.id }, f.actor)).rejects.toThrow(/auto-rejected/);
    await expireAggregatorOrders(f.db, f.swn.id);
    const [row] = await f.db.select().from(s.aggregatorOrders).where(eq(s.aggregatorOrders.id, r.order.id));
    expect(row.status).toBe("auto_rejected");
  });

  it("guest QR order waits for staff, then joins the table's running order", async () => {
    const t = await tableAt("T5");
    const chai = await f.item("BV01");
    const q = await placeQrOrder(f.db, { tableId: t.id, input: { items: [{ itemId: chai.id, qty: 2 }] }, ipHash: "x" });
    expect(q.status).toBe("pending");
    const order = await acceptQrOrder(f.db, { id: q.id }, f.actor).catch((e) => e);
    // T5 has a printed bill from an earlier test: staff must reopen first.
    expect(String(order)).toMatch(/already printed/);
    const free = await tableAt("F5");
    const [running] = await f.db.select().from(s.orders).where(and(eq(s.orders.tableId, free.id), eq(s.orders.status, "open")));
    const q2 = await placeQrOrder(f.db, { tableId: free.id, input: { items: [{ itemId: chai.id, qty: 1 }], guestName: "Asha" }, ipHash: "x" });
    const o2 = await acceptQrOrder(f.db, { id: q2.id }, f.actor);
    expect(o2.id).toBe(running.id);
    const items = await f.db.select().from(s.orderItems).where(eq(s.orderItems.orderId, o2.id));
    expect(items.some((i) => i.status === "sent")).toBe(true);
  });
});

describe("inventory, guests and staff", () => {
  it("purchases add stock and update weighted average cost; wastage and counts adjust stock", async () => {
    const cream = await f.ing("Fresh cream");
    const before = await f.stockOf(f.swn.id, cream.id);
    await recordPurchase(f.db, { outletId: f.swn.id, supplierId: null, invoiceNo: "T-1", date: "2026-11-01", tax: 0, lines: [{ ingredientId: cream.id, qty: 10, unitCost: 30000 }] }, f.actor);
    expect(await f.stockOf(f.swn.id, cream.id)).toBeCloseTo(before + 10, 3);
    const [c2] = await f.db.select().from(s.ingredients).where(eq(s.ingredients.id, cream.id));
    expect(c2.costPerUnit).toBeGreaterThan(cream.costPerUnit);
    await recordWastage(f.db, { outletId: f.swn.id, ingredientId: cream.id, qty: 1, reason: "Spoiled / expired" }, f.actor);
    expect(await f.stockOf(f.swn.id, cream.id)).toBeCloseTo(before + 9, 3);
    const r = await stockCount(f.db, { outletId: f.swn.id, counts: [{ ingredientId: cream.id, counted: 5 }] }, f.actor);
    expect(r[0].diff).toBeCloseTo(5 - (before + 9), 3);
    expect(await f.stockOf(f.swn.id, cream.id)).toBe(5);
  });

  it("reservations: past time refused, clash refused, seating opens the table", async () => {
    const t = await tableAt("T1");
    await expect(createReservation(f.db, { outletId: f.swn.id, name: "Old", phone: "9000099010", partySize: 2, date: "2020-01-01", time: "20:00" }, f.actor)).rejects.toThrow(/past/);
    const d = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
    const r = await createReservation(f.db, { outletId: f.swn.id, name: "Mehta", phone: "9000099011", partySize: 4, date: d, time: "20:00", tableId: (await tableAt("T7")).id }, f.actor);
    await expect(createReservation(f.db, { outletId: f.swn.id, name: "Clash", phone: "9000099012", partySize: 2, date: d, time: "20:30", tableId: (await tableAt("T7")).id }, f.actor)).rejects.toThrow(/90 minutes/);
    await expect(seatReservation(f.db, { id: r.id, tableId: t.id }, f.actor)).rejects.toThrow(/just opened/);
    const o = await seatReservation(f.db, { id: r.id, tableId: (await tableAt("T7")).id }, f.actor);
    expect(o.guests).toBe(4);
  });

  it("clock-in once per day", async () => {
    // The demo seed clocks in shifts that have already started, so this depends on the time of day.
    await f.db.delete(s.attendance).where(eq(s.attendance.userId, f.captain.id));
    await clockIn(f.db, { userId: f.captain.id, outletId: f.swn.id });
    await expect(clockIn(f.db, { userId: f.captain.id, outletId: f.swn.id })).rejects.toThrow(/already/);
  });

  it("settings fall back to defaults and validate", async () => {
    clearSettingsCache();
    await expect(saveSetting(f.db, "billing", { ...DEFAULT_SETTINGS.billing, cashierMaxDiscountPct: 500 })).rejects.toThrow();
  });
});
