"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { bills, customers, orderItems, orders, tables } from "@/db/schema";
import { run, UserError, type ActionState } from "@/lib/action";
import { AuthzError, requirePerm, type SessionUser } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { can } from "@/lib/permissions";
import { applyDiscount, attachCustomer, generateBill, markPrinted, redeemPoints, reopenBill, setServiceCharge, settleBill, voidBill } from "@/server/billing";
import { upsertCustomer } from "@/server/guests";
import { addItems, cancelItem, cancelOrder, fireKot, LineInput, markServed, markTableClean, mergeOrders, moveTable, openOrder, runningOrderForTable, setComplimentary, setGuests, setUnsentQty } from "@/server/orders";

const actor = (u: SessionUser) => ({ userId: u.id, userName: u.name });

/** Staff pinned to an outlet may only touch that outlet's records. */
function assertOutlet(u: SessionUser, outletId: string) {
  if (u.role !== "owner" && u.outletId && u.outletId !== outletId) throw new AuthzError("This belongs to another outlet.");
}

async function orderOutlet(orderId: string) {
  const db = await getDb();
  const [o] = await db.select({ outletId: orders.outletId }).from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!o) throw new UserError("Order not found.");
  return o.outletId;
}
async function billOutlet(billId: string) {
  const db = await getDb();
  const [b] = await db.select({ outletId: bills.outletId }).from(bills).where(eq(bills.id, billId)).limit(1);
  if (!b) throw new UserError("Bill not found.");
  return b.outletId;
}
async function itemOutlet(itemId: string) {
  const db = await getDb();
  const [r] = await db.select({ outletId: orders.outletId }).from(orderItems).innerJoin(orders, eq(orders.id, orderItems.orderId)).where(eq(orderItems.id, itemId)).limit(1);
  if (!r) throw new UserError("Item not found.");
  return r.outletId;
}

const Uuid = z.uuid();

/** Opens a table (or returns its running order) — captain/POS. */
export async function openTableAction(input: { tableId: string; guests: number }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("orders.take");
    const db = await getDb();
    const tableId = Uuid.parse(input.tableId);
    const [t] = await db.select().from(tables).where(eq(tables.id, tableId)).limit(1);
    if (!t) throw new UserError("Table not found.");
    assertOutlet(u, t.outletId);
    const existing = await runningOrderForTable(db, tableId);
    if (existing) return { ok: true, data: { orderId: existing.id } };
    const o = await openOrder(db, { outletId: t.outletId, type: "dine_in", source: u.role === "captain" ? "captain" : "pos", tableId, guests: input.guests, captainId: u.role === "captain" ? u.id : null }, actor(u));
    return { ok: true, data: { orderId: o.id } };
  });
}

const CounterInput = z.object({
  type: z.enum(["takeaway", "delivery"]),
  customerName: z.string().trim().max(60).default(""),
  customerPhone: z.string().trim().max(15).default(""),
  deliveryAddress: z.string().trim().max(300).default(""),
});

export async function openCounterOrderAction(input: z.input<typeof CounterInput>): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("pos.use");
    const db = await getDb();
    const p = CounterInput.parse(input);
    if (p.type === "delivery" && !p.deliveryAddress) throw new UserError("Enter the delivery address.");
    let customerId: string | null = null;
    if (p.customerPhone) customerId = (await upsertCustomer(db, { phone: p.customerPhone, name: p.customerName })).id;
    const outletId = await opOutlet(db, u);
    const o = await openOrder(db, { outletId, type: p.type, source: "pos", customerId, customerName: p.customerName, customerPhone: p.customerPhone, deliveryAddress: p.deliveryAddress }, actor(u));
    return { ok: true, data: { orderId: o.id } };
  });
}

/** Adds lines and (optionally) sends the KOT in one step — the usual "Send to kitchen" button. */
export async function addItemsAction(input: { orderId: string; lines: z.input<typeof LineInput>[]; fire: boolean }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("orders.take");
    const db = await getDb();
    const orderId = Uuid.parse(input.orderId);
    assertOutlet(u, await orderOutlet(orderId));
    const lines = z.array(LineInput).max(60).parse(input.lines);
    if (lines.length) await addItems(db, { orderId, lines }, actor(u));
    const k = input.fire ? await fireKot(db, { orderId }, actor(u)) : [];
    return { ok: true, message: k.length ? `KOT ${k.map((x) => `#${x.number}`).join(", ")} sent to the kitchen` : lines.length ? "Items added" : "Nothing new to send", data: { kots: k.map((x) => ({ id: x.id, number: x.number, station: x.stationCode })) } };
  });
}

export async function fireKotAction(input: { orderId: string }): Promise<ActionState> {
  return addItemsAction({ orderId: input.orderId, lines: [], fire: true });
}

export async function cancelItemAction(input: { orderItemId: string; reason: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("orders.cancel_unsent");
    const db = await getDb();
    const id = Uuid.parse(input.orderItemId);
    assertOutlet(u, await itemOutlet(id));
    const r = await cancelItem(db, { orderItemId: id, reason: String(input.reason ?? "").slice(0, 80), allowSent: can(u.role, "orders.cancel_sent") }, actor(u));
    return { ok: true, message: r.sent ? (r.started ? "Cancelled. Cancel KOT printed; logged as wastage." : "Cancelled. Cancel KOT printed; stock returned.") : "Removed" };
  });
}

export async function setQtyAction(input: { orderItemId: string; qty: number }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("orders.take");
    const db = await getDb();
    const id = Uuid.parse(input.orderItemId);
    assertOutlet(u, await itemOutlet(id));
    await setUnsentQty(db, { orderItemId: id, qty: z.number().int().min(0).max(99).parse(input.qty) }, actor(u));
  });
}

export async function complimentaryAction(input: { orderItemId: string; reason: string; on: boolean }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("orders.complimentary");
    const db = await getDb();
    const id = Uuid.parse(input.orderItemId);
    assertOutlet(u, await itemOutlet(id));
    await setComplimentary(db, { orderItemId: id, reason: String(input.reason ?? "").slice(0, 80), on: Boolean(input.on) }, actor(u));
    return { ok: true, message: input.on ? "Marked complimentary" : "Complimentary removed" };
  });
}

export async function moveTableAction(input: { orderId: string; toTableId: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("orders.take");
    const db = await getDb();
    const orderId = Uuid.parse(input.orderId);
    assertOutlet(u, await orderOutlet(orderId));
    await moveTable(db, { orderId, toTableId: Uuid.parse(input.toTableId) }, actor(u));
    return { ok: true, message: "Table changed" };
  });
}

export async function mergeAction(input: { targetOrderId: string; sourceOrderId: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("orders.take");
    const db = await getDb();
    const t = Uuid.parse(input.targetOrderId);
    const s = Uuid.parse(input.sourceOrderId);
    assertOutlet(u, await orderOutlet(t));
    assertOutlet(u, await orderOutlet(s));
    await mergeOrders(db, { targetOrderId: t, sourceOrderId: s }, actor(u));
    return { ok: true, message: "Orders merged" };
  });
}

export async function cancelOrderAction(input: { orderId: string; reason: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("orders.cancel_unsent");
    const db = await getDb();
    const id = Uuid.parse(input.orderId);
    assertOutlet(u, await orderOutlet(id));
    await cancelOrder(db, { orderId: id, reason: String(input.reason ?? "").slice(0, 80), allowSent: can(u.role, "orders.cancel_sent") }, actor(u));
    return { ok: true, message: "Order cancelled" };
  });
}

export async function guestsAction(input: { orderId: string; guests: number }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("orders.take");
    const id = Uuid.parse(input.orderId);
    assertOutlet(u, await orderOutlet(id));
    await setGuests(await getDb(), { orderId: id, guests: Number(input.guests) || 0 });
  });
}

export async function servedAction(input: { orderId: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("orders.take");
    const id = Uuid.parse(input.orderId);
    assertOutlet(u, await orderOutlet(id));
    await markServed(await getDb(), { orderId: id });
    return { ok: true, message: "Marked served" };
  });
}

export async function cleanTableAction(input: { tableId: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("floor.view");
    const db = await getDb();
    const id = Uuid.parse(input.tableId);
    const [t] = await db.select({ outletId: tables.outletId }).from(tables).where(eq(tables.id, id)).limit(1);
    if (!t) throw new UserError("Table not found.");
    assertOutlet(u, t.outletId);
    await markTableClean(db, id);
  });
}

// ---------------- Billing ----------------

export async function generateBillAction(input: { orderId: string; splits?: string[][] }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("bills.print");
    const db = await getDb();
    const id = Uuid.parse(input.orderId);
    assertOutlet(u, await orderOutlet(id));
    const splits = z.array(z.array(z.uuid()).max(100)).max(10).optional().parse(input.splits);
    const b = await generateBill(db, { orderId: id, splits }, actor(u));
    return { ok: true, message: b.length > 1 ? `${b.length} split bills ready` : `Bill ${b[0].number} ready`, data: { billIds: b.map((x) => x.id) } };
  });
}

export async function discountAction(input: { billId: string; kind: "pct" | "flat"; value: number; reason: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("bills.discount");
    const db = await getDb();
    const id = Uuid.parse(input.billId);
    assertOutlet(u, await billOutlet(id));
    const value = z.number().min(0).max(10_000_000).parse(input.kind === "flat" ? Math.round(Number(input.value) * 100) : Number(input.value));
    await applyDiscount(db, { billId: id, kind: input.kind === "flat" ? "flat" : "pct", value, reason: String(input.reason ?? "").slice(0, 80), unlimited: can(u.role, "bills.discount_unlimited") }, actor(u));
    return { ok: true, message: value ? "Discount applied" : "Discount removed" };
  });
}

export async function serviceChargeAction(input: { billId: string; optIn: boolean }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("bills.settle");
    const id = Uuid.parse(input.billId);
    assertOutlet(u, await billOutlet(id));
    await setServiceCharge(await getDb(), { billId: id, optIn: Boolean(input.optIn) }, actor(u));
    return { ok: true, message: input.optIn ? "Service charge added (guest agreed)" : "Service charge removed" };
  });
}

export async function billCustomerAction(input: { billId: string; phone: string; name: string; gstin?: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("customers.lookup");
    const db = await getDb();
    const id = Uuid.parse(input.billId);
    assertOutlet(u, await billOutlet(id));
    const gstin = (input.gstin ?? "").trim().toUpperCase();
    if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) throw new UserError("That GSTIN does not look right (15 characters, e.g. 09ABCDE1234F1Z5).");
    if (!input.phone.trim()) {
      await attachCustomer(db, { billId: id, customerId: null, gstin });
      return { ok: true, message: "Guest removed from bill" };
    }
    const c = await upsertCustomer(db, { phone: input.phone, name: input.name });
    await attachCustomer(db, { billId: id, customerId: c.id, gstin });
    return { ok: true, message: `${c.name || "Guest"} · ${c.points} points`, data: { points: c.points } };
  });
}

export async function redeemAction(input: { billId: string; points: number }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("bills.settle");
    const id = Uuid.parse(input.billId);
    assertOutlet(u, await billOutlet(id));
    await redeemPoints(await getDb(), { billId: id, points: Math.floor(Number(input.points) || 0) }, actor(u));
    return { ok: true, message: input.points ? "Points applied" : "Points removed" };
  });
}

const TenderSchema = z.array(z.object({ mode: z.enum(["cash", "upi", "card", "wallet", "due"]), amount: z.number().int().min(0).max(100_000_000), reference: z.string().max(60).optional() })).max(6);

export async function settleAction(input: { billId: string; tenders: z.input<typeof TenderSchema> }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("bills.settle");
    const id = Uuid.parse(input.billId);
    assertOutlet(u, await billOutlet(id));
    const b = await settleBill(await getDb(), { billId: id, tenders: TenderSchema.parse(input.tenders) }, actor(u));
    return { ok: true, message: `Bill ${b.number} settled` };
  });
}

export async function reopenBillAction(input: { billId: string; reason: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("bills.reopen");
    const id = Uuid.parse(input.billId);
    assertOutlet(u, await billOutlet(id));
    await reopenBill(await getDb(), { billId: id, reason: String(input.reason ?? "").slice(0, 80) }, actor(u));
    return { ok: true, message: "Bill reopened. Add or remove items, then print again (same bill number)." };
  });
}

export async function voidBillAction(input: { billId: string; reason: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("bills.void");
    const id = Uuid.parse(input.billId);
    assertOutlet(u, await billOutlet(id));
    await voidBill(await getDb(), { billId: id, reason: String(input.reason ?? "").slice(0, 80) }, actor(u));
    return { ok: true, message: "Bill voided" };
  });
}

export async function printedAction(input: { billId: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("bills.print");
    const id = Uuid.parse(input.billId);
    assertOutlet(u, await billOutlet(id));
    await markPrinted(await getDb(), id, actor(u));
  });
}

/** Guest lookup by phone for the POS (name + points). */
export async function lookupCustomerAction(input: { phone: string }): Promise<ActionState> {
  return run(async () => {
    await requirePerm("customers.lookup");
    const db = await getDb();
    const digits = String(input.phone ?? "").replace(/\D/g, "").slice(-10);
    if (digits.length !== 10) return { ok: true, data: null };
    const [c] = await db.select({ id: customers.id, name: customers.name, points: customers.points, visits: customers.visits, due: customers.due }).from(customers).where(eq(customers.phone, digits)).limit(1);
    return { ok: true, data: c ?? null };
  });
}
