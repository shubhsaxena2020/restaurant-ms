import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { DB, Executor, Tx } from "@/db";
import { nextCounter, rowsOf } from "@/db";
import { billItems, bills, customers, dayCloses, loyaltyLedger, menuItems, orderItems, orders, outlets, payments, tables, type PayMode } from "@/db/schema";
import { audit } from "@/lib/audit";
import { computeBill, type TaxMode } from "@/lib/billing-math";
import { UserError } from "@/lib/errors";
import { getSettings } from "@/lib/settings";
import { shortFY, financialYear } from "@/lib/time";
import { bizDate, type Actor } from "./common";
import { lockOrder } from "./orders";

type Bill = typeof bills.$inferSelect;
type Order = typeof orders.$inferSelect;

/** `PREFIX/YY-YY/NNNNN` per outlet per financial year (≤ 16 chars, consecutive, Rule 46). */
export async function nextBillNumber(db: Executor, outlet: { id: string; billPrefix: string }, date: string): Promise<string> {
  const n = await nextCounter(db, `bill:${outlet.id}:${financialYear(date)}`);
  return `${outlet.billPrefix}/${shortFY(date)}/${String(n).padStart(5, "0")}`;
}

export function taxModeFor(order: Pick<Order, "source">, gstScheme: "regular" | "composition" | "unregistered"): TaxMode {
  if (order.source === "swiggy" || order.source === "zomato") return "eco_9_5";
  return gstScheme === "regular" ? "gst" : gstScheme;
}

async function lockBill(tx: Tx, billId: string): Promise<Bill> {
  const res = await tx.execute(sql`select id from bills where id = ${billId} for update`);
  if (!rowsOf(res).length) throw new UserError("Bill not found.");
  const [b] = await tx.select().from(bills).where(eq(bills.id, billId)).limit(1);
  return b;
}

/** Recomputes a bill's totals from its items and its current discount / loyalty / service-charge choices. */
export async function recomputeBill(tx: Executor, billId: string) {
  const [b] = await tx.select().from(bills).where(eq(bills.id, billId)).limit(1);
  if (!b) throw new UserError("Bill not found.");
  const [items, cfg] = await Promise.all([tx.select().from(billItems).where(eq(billItems.billId, billId)), getSettings(tx, ["billing", "taxGroups"])]);
  const r = computeBill({
    lines: items.map((i) => ({ amount: i.amount, taxGroupId: i.taxGroupId })),
    discount: b.discount,
    loyaltyValue: b.loyaltyValue,
    packing: b.packing,
    delivery: b.delivery,
    serviceChargeBp: b.serviceOptIn && cfg.billing.serviceChargeEnabled ? cfg.billing.serviceChargeBp : 0,
    mode: b.taxMode,
    inclusive: cfg.billing.pricesIncludeTax,
    roundOff: cfg.billing.roundOff,
    taxGroups: cfg.taxGroups,
    defaultTaxGroupId: cfg.billing.defaultTaxGroupId,
  });
  const taxes = [...r.taxes, ...r.serviceTaxes.map((t) => ({ ...t, label: `${t.label} on service charge` }))];
  const [updated] = await tx
    .update(bills)
    .set({ subtotal: r.subtotal, discount: r.discount, loyaltyValue: r.loyaltyValue, taxable: r.taxable, taxTotal: r.taxTotal, taxes, serviceCharge: r.serviceCharge, serviceTax: r.serviceTax, roundOff: r.roundOff, total: r.total })
    .where(eq(bills.id, billId))
    .returning();
  return updated;
}

/**
 * Prints the bill for an order (optionally split by items). Every item must already be sent to
 * the kitchen. A reopened order reuses its existing bill numbers, so the series has no gaps.
 */
export async function generateBill(db: DB, a: { orderId: string; splits?: string[][]; now?: Date }, actor: Actor): Promise<Bill[]> {
  const date = await bizDate(db, a.now);
  const cfg = await getSettings(db, ["billing"]);
  const created = await db.transaction(async (tx) => {
    const o = await lockOrder(tx, a.orderId);
    if (o.status !== "open") throw new UserError(o.status === "billed" ? "This order is already billed." : "This order is closed.");
    const items = await tx.select().from(orderItems).where(and(eq(orderItems.orderId, o.id), ne(orderItems.status, "cancelled"))).orderBy(asc(orderItems.createdAt));
    if (!items.length) throw new UserError("There is nothing to bill on this order.");
    if (items.some((i) => i.status === "new")) throw new UserError("Some items are not sent to the kitchen yet. Send the KOT first.");
    const ids = new Set(items.map((i) => i.id));
    let splits = a.splits?.filter((s) => s.length) ?? [];
    if (!splits.length) splits = [[...ids]];
    const seen = new Set<string>();
    for (const s of splits) for (const id of s) {
      if (!ids.has(id) || seen.has(id)) throw new UserError("Each item must be on exactly one split bill.");
      seen.add(id);
    }
    if (seen.size !== ids.size) throw new UserError("Every item must be on one of the split bills.");
    if (splits.length > 10) throw new UserError("At most 10 split bills.");

    const [outlet] = await tx.select().from(outlets).where(eq(outlets.id, o.outletId)).limit(1);
    const mode = taxModeFor(o, cfg.billing.gstScheme);
    const packingByItem = new Map((await tx.select({ id: menuItems.id, p: menuItems.packingCharge }).from(menuItems).where(inArray(menuItems.id, [...new Set(items.map((i) => i.itemId))]))).map((r) => [r.id, r.p]));
    const existing = await tx.select().from(bills).where(and(eq(bills.orderId, o.id), eq(bills.status, "open"), eq(bills.paid, 0))).orderBy(asc(bills.createdAt), asc(bills.number));
    const out: Bill[] = [];
    for (let k = 0; k < splits.length; k++) {
      const subset = items.filter((i) => splits[k].includes(i.id));
      const takeaway = o.type === "takeaway" || o.type === "delivery";
      const packing = takeaway ? subset.reduce((s, i) => s + (packingByItem.get(i.itemId) ?? 0) * i.qty, 0) + (k === 0 ? cfg.billing.takeawayPacking : 0) : 0;
      const delivery = o.type === "delivery" && k === 0 ? cfg.billing.deliveryCharge : 0;
      const label = splits.length > 1 ? `${k + 1}/${splits.length}` : "";
      let bill: Bill;
      const base = { subtotal: 0, discount: 0, discountReason: "", loyaltyPoints: 0, loyaltyValue: 0, packing, delivery, serviceOptIn: false, taxable: 0, taxTotal: 0, total: 0, splitLabel: label, taxMode: mode, customerId: o.customerId, businessDate: date };
      if (existing[k]) {
        [bill] = await tx.update(bills).set({ ...base, modifiedCount: existing[k].modifiedCount }).where(eq(bills.id, existing[k].id)).returning();
        await tx.delete(billItems).where(eq(billItems.billId, bill.id));
      } else {
        const number = await nextBillNumber(tx, outlet, date);
        [bill] = await tx.insert(bills).values({ ...base, outletId: o.outletId, orderId: o.id, number, createdBy: actor.userId }).returning();
      }
      await tx.insert(billItems).values(
        subset.map((i) => ({
          billId: bill.id,
          orderItemId: i.id,
          name: i.variantName ? `${i.name} (${i.variantName})` : i.name,
          qty: i.qty,
          unitPrice: i.unitPrice + i.addonTotal,
          amount: i.complimentary ? 0 : (i.unitPrice + i.addonTotal) * i.qty,
          taxGroupId: i.taxGroupId,
        })),
      );
      out.push(await recomputeBill(tx, bill.id));
    }
    // Bills left over from a previous, larger split are cancelled (their numbers stay used).
    for (const extra of existing.slice(splits.length)) await tx.update(bills).set({ status: "void", voidReason: "Superseded when the order was re-billed", voidedBy: actor.userId }).where(eq(bills.id, extra.id));
    await tx.update(orders).set({ status: "billed" }).where(eq(orders.id, o.id));
    return { out, o };
  });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: created.o.outletId, action: "bill.generate", entity: "order", entityId: a.orderId, details: { bills: created.out.map((b) => b.number), totals: created.out.map((b) => b.total) } });
  return created.out;
}

async function openBillForEdit(tx: Tx, billId: string): Promise<Bill> {
  const b = await lockBill(tx, billId);
  if (b.status !== "open" || b.paid > 0) throw new UserError("Only unpaid open bills can be changed.");
  return b;
}

/** Bill discount (percent or flat) with a mandatory reason; cashiers are capped at the configured %. */
export async function applyDiscount(db: DB, a: { billId: string; kind: "pct" | "flat"; value: number; reason: string; unlimited: boolean }, actor: Actor) {
  const cfg = await getSettings(db, ["billing"]);
  const b = await db.transaction(async (tx) => {
    const b = await openBillForEdit(tx, a.billId);
    const base = b.subtotal - b.loyaltyValue;
    const amount = a.kind === "pct" ? Math.round((base * Math.max(0, Math.min(100, a.value))) / 100) : Math.round(a.value);
    if (amount < 0 || amount > base) throw new UserError("Discount cannot be more than the bill.");
    if (amount > 0 && a.reason.trim().length < 2) throw new UserError("Choose a reason for the discount.");
    const pctOf = base > 0 ? (amount * 100) / base : 0;
    if (!a.unlimited && pctOf > cfg.billing.cashierMaxDiscountPct + 1e-9) throw new UserError(`Discounts above ${cfg.billing.cashierMaxDiscountPct}% need a manager.`);
    await tx.update(bills).set({ discount: amount, discountReason: amount ? a.reason.trim() : "", discountBy: amount ? actor.userId : null }).where(eq(bills.id, b.id));
    return recomputeBill(tx, b.id);
  });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: b.outletId, action: "bill.discount", entity: "bill", entityId: b.id, details: { number: b.number, discount: b.discount, subtotal: b.subtotal, reason: b.discountReason } });
  return b;
}

/** Voluntary service charge: only when the guest agrees (CCPA guidelines). */
export async function setServiceCharge(db: DB, a: { billId: string; optIn: boolean }, actor: Actor) {
  const cfg = await getSettings(db, ["billing"]);
  if (a.optIn && !cfg.billing.serviceChargeEnabled) throw new UserError("Service charge is switched off in Settings.");
  const b = await db.transaction(async (tx) => {
    const b = await openBillForEdit(tx, a.billId);
    await tx.update(bills).set({ serviceOptIn: a.optIn }).where(eq(bills.id, b.id));
    return recomputeBill(tx, b.id);
  });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: b.outletId, action: a.optIn ? "bill.service_charge_opt_in" : "bill.service_charge_removed", entity: "bill", entityId: b.id, details: { number: b.number, amount: b.serviceCharge } });
  return b;
}

export async function attachCustomer(db: DB, a: { billId: string; customerId: string | null; gstin?: string }) {
  return db.transaction(async (tx) => {
    const b = await openBillForEdit(tx, a.billId);
    await tx.update(bills).set({ customerId: a.customerId, customerGstin: a.gstin ?? b.customerGstin, loyaltyPoints: a.customerId ? b.loyaltyPoints : 0, loyaltyValue: a.customerId ? b.loyaltyValue : 0 }).where(eq(bills.id, b.id));
    await tx.update(orders).set({ customerId: a.customerId }).where(eq(orders.id, b.orderId));
    return recomputeBill(tx, b.id);
  });
}

/** Redeems loyalty points as a pre-tax discount (deducted from the balance when the bill is settled). */
export async function redeemPoints(db: DB, a: { billId: string; points: number }, actor: Actor) {
  const cfg = await getSettings(db, ["loyalty"]);
  if (!cfg.loyalty.enabled) throw new UserError("Loyalty is switched off.");
  const b = await db.transaction(async (tx) => {
    const b = await openBillForEdit(tx, a.billId);
    if (!b.customerId) throw new UserError("Add the guest's phone number first.");
    const [c] = await tx.select().from(customers).where(eq(customers.id, b.customerId)).limit(1);
    const points = Math.floor(a.points);
    if (points < 0) throw new UserError("Invalid points.");
    if (points > 0) {
      if (points > c.points) throw new UserError(`Only ${c.points} points available.`);
      if (points < cfg.loyalty.minRedeemPoints) throw new UserError(`Redeem at least ${cfg.loyalty.minRedeemPoints} points.`);
      if (points * cfg.loyalty.pointValuePaise > Math.floor((b.subtotal * cfg.loyalty.maxRedeemPct) / 100)) throw new UserError(`Points can cover at most ${cfg.loyalty.maxRedeemPct}% of the bill.`);
    }
    await tx.update(bills).set({ loyaltyPoints: points, loyaltyValue: points * cfg.loyalty.pointValuePaise }).where(eq(bills.id, b.id));
    return recomputeBill(tx, b.id);
  });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: b.outletId, action: "bill.loyalty_redeem", entity: "bill", entityId: b.id, details: { number: b.number, points: b.loyaltyPoints, value: b.loyaltyValue } });
  return b;
}

export async function isDayClosed(db: Executor, outletId: string, date: string): Promise<boolean> {
  const rows = await db.select({ id: dayCloses.id }).from(dayCloses).where(and(eq(dayCloses.outletId, outletId), eq(dayCloses.businessDate, date), isNull(dayCloses.reopenedAt))).limit(1);
  return rows.length > 0;
}

export type Tender = { mode: PayMode; amount: number; reference?: string };

/**
 * Settles a bill with one or more tenders (cash + UPI, etc.). The bill row is locked, the tenders
 * must exactly cover the balance, and settling the last bill frees the table and credits loyalty.
 */
export async function settleBill(db: DB, a: { billId: string; tenders: Tender[]; now?: Date }, actor: Actor) {
  const date = await bizDate(db, a.now);
  const cfg = await getSettings(db, ["billing", "loyalty"]);
  const r = await db.transaction(async (tx) => {
    const b = await lockBill(tx, a.billId);
    if (b.status !== "open") throw new UserError(b.status === "settled" ? "This bill is already settled." : "This bill is void.");
    const [o] = await tx.select().from(orders).where(eq(orders.id, b.orderId)).limit(1);
    if (o.status !== "billed") throw new UserError("The order was reopened. Print the bill again before settling.");
    if (await isDayClosed(tx, b.outletId, date)) throw new UserError("Today's business day is closed for this outlet. Ask the owner to reopen it.");
    const tenders = a.tenders.filter((t) => t.amount > 0);
    const due = b.total - b.paid;
    const sum = tenders.reduce((s, t) => s + Math.round(t.amount), 0);
    if (due > 0 && !tenders.length) throw new UserError("Enter the payment.");
    if (sum !== due) throw new UserError(sum > due ? "Payment is more than the bill. Enter only the bill amount; give change for cash." : `₹${((due - sum) / 100).toFixed(2)} is still due.`);
    const creditAmt = tenders.filter((t) => t.mode === "due").reduce((s, t) => s + t.amount, 0);
    if (creditAmt > 0 && !b.customerId) throw new UserError("Add the guest's phone number to put the bill on their account.");
    if (tenders.length)
      await tx.insert(payments).values(tenders.map((t) => ({ billId: b.id, outletId: b.outletId, businessDate: date, mode: t.mode, amount: Math.round(t.amount), reference: (t.reference ?? "").slice(0, 60), createdBy: actor.userId })));
    const [settled] = await tx.update(bills).set({ paid: b.total, status: "settled", settledAt: new Date() }).where(eq(bills.id, b.id)).returning();

    // Loyalty and guest stats.
    if (b.customerId) {
      const earned = cfg.loyalty.enabled ? Math.floor((b.total - creditAmt) / 10000) * cfg.loyalty.earnPer100 : 0;
      const ledger: (typeof loyaltyLedger.$inferInsert)[] = [];
      if (b.loyaltyPoints > 0) ledger.push({ customerId: b.customerId, billId: b.id, points: -b.loyaltyPoints, kind: "redeem", note: b.number });
      if (earned > 0) ledger.push({ customerId: b.customerId, billId: b.id, points: earned, kind: "earn", note: b.number });
      if (ledger.length) await tx.insert(loyaltyLedger).values(ledger);
      const delta = earned - b.loyaltyPoints;
      const res = await tx.execute(sql`update customers set points = points + ${delta}, spent = spent + ${b.total}, due = due + ${creditAmt}, last_visit_at = now() where id = ${b.customerId} and points + ${delta} >= 0 returning id`);
      if (!rowsOf(res).length) throw new UserError("The guest no longer has enough loyalty points.");
    }

    // Close the order once every bill on it is settled.
    const open = await tx.select({ id: bills.id }).from(bills).where(and(eq(bills.orderId, b.orderId), eq(bills.status, "open"))).limit(1);
    if (!open.length) {
      await tx.update(orders).set({ status: "settled", closedAt: new Date() }).where(eq(orders.id, b.orderId));
      if (o.tableId && cfg.billing.cleaningAfterSettle) await tx.update(tables).set({ cleaningSince: new Date() }).where(eq(tables.id, o.tableId));
      if (b.customerId) await tx.update(customers).set({ visits: sql`${customers.visits} + 1` }).where(eq(customers.id, b.customerId));
    }
    return settled;
  });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: r.outletId, action: "bill.settle", entity: "bill", entityId: r.id, details: { number: r.number, total: r.total, modes: a.tenders.filter((t) => t.amount > 0).map((t) => `${t.mode}:${t.amount}`) } });
  return r;
}

/** Reopens an unpaid printed bill so items can be added/removed; the bill number is kept for the re-print. */
export async function reopenBill(db: DB, a: { billId: string; reason: string }, actor: Actor) {
  if (a.reason.trim().length < 2) throw new UserError("Give a reason for reopening the bill.");
  const b = await db.transaction(async (tx) => {
    const b = await lockBill(tx, a.billId);
    if (b.status !== "open" || b.paid > 0) throw new UserError("Only unpaid open bills can be reopened.");
    await lockOrder(tx, b.orderId);
    const siblings = await tx.select().from(bills).where(and(eq(bills.orderId, b.orderId), eq(bills.status, "open")));
    if (siblings.some((s) => s.paid > 0)) throw new UserError("Part of this order is already paid; void instead.");
    for (const s of siblings) {
      await tx.delete(billItems).where(eq(billItems.billId, s.id));
      await tx.update(bills).set({ modifiedCount: s.modifiedCount + 1, subtotal: 0, taxable: 0, taxTotal: 0, taxes: [], total: 0, discount: 0, loyaltyValue: 0, loyaltyPoints: 0, serviceCharge: 0, serviceTax: 0, roundOff: 0 }).where(eq(bills.id, s.id));
    }
    await tx.update(orders).set({ status: "open" }).where(eq(orders.id, b.orderId));
    return b;
  });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: b.outletId, action: "bill.reopen", entity: "bill", entityId: b.id, details: { number: b.number, total_before: b.total, reason: a.reason } });
}

/** Voids a bill (number stays used). Settled money is refunded in the same modes; the order is cancelled when no live bill remains. */
export async function voidBill(db: DB, a: { billId: string; reason: string; now?: Date }, actor: Actor) {
  if (a.reason.trim().length < 2) throw new UserError("Give a reason for voiding the bill.");
  const date = await bizDate(db, a.now);
  const b = await db.transaction(async (tx) => {
    const b = await lockBill(tx, a.billId);
    if (b.status === "void") throw new UserError("Already void.");
    if (b.paid > 0) {
      const pays = await tx.select().from(payments).where(and(eq(payments.billId, b.id), eq(payments.kind, "payment")));
      if (pays.length) await tx.insert(payments).values(pays.map((p) => ({ billId: b.id, outletId: b.outletId, businessDate: date, mode: p.mode, amount: p.amount, reference: `Refund of ${b.number}`, kind: "refund" as const, createdBy: actor.userId })));
      if (b.customerId) {
        const credit = pays.filter((p) => p.mode === "due").reduce((s, p) => s + p.amount, 0);
        const led = await tx.select().from(loyaltyLedger).where(eq(loyaltyLedger.billId, b.id));
        const pts = led.reduce((s, l) => s + l.points, 0);
        if (pts) await tx.insert(loyaltyLedger).values({ customerId: b.customerId, billId: b.id, points: -pts, kind: "adjust", note: `Void ${b.number}` });
        await tx.execute(sql`update customers set points = greatest(0, points - ${pts}), spent = greatest(0, spent - ${b.total}), due = greatest(0, due - ${credit}) where id = ${b.customerId}`);
      }
    }
    await tx.update(bills).set({ status: "void", voidReason: a.reason.trim(), voidedBy: actor.userId }).where(eq(bills.id, b.id));
    const live = await tx.select({ id: bills.id }).from(bills).where(and(eq(bills.orderId, b.orderId), ne(bills.status, "void"))).limit(1);
    if (!live.length) await tx.update(orders).set({ status: "cancelled", closedAt: new Date() }).where(eq(orders.id, b.orderId));
    return b;
  });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: b.outletId, action: "bill.void", entity: "bill", entityId: b.id, details: { number: b.number, total: b.total, refunded: b.paid, reason: a.reason } });
}

export async function markPrinted(db: DB, billId: string, actor: Actor) {
  const [b] = await db.update(bills).set({ printedCount: sql`${bills.printedCount} + 1` }).where(eq(bills.id, billId)).returning();
  if (b && b.printedCount > 1) await audit(db, { userId: actor.userId, userName: actor.userName, outletId: b.outletId, action: "bill.reprint", entity: "bill", entityId: b.id, details: { number: b.number, count: b.printedCount } });
  return b;
}
