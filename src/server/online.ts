import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db";
import { aggregatorOrders, itemOutlets, itemVariants, kots, menuItems, outlets, qrOrders, tableRequests, tables, type QrItem } from "@/db/schema";
import { audit } from "@/lib/audit";
import { UserError } from "@/lib/errors";
import { getSetting } from "@/lib/settings";
import type { Actor } from "./common";
import { generateBill, settleBill } from "./billing";
import { addItems, fireKot, openOrder, resolveLines, runningOrderForTable, type LineInput } from "./orders";

// ---------------- Aggregators (simulated Swiggy / Zomato inbound) ----------------

export const AggPayload = z.object({
  platform: z.enum(["swiggy", "zomato"]),
  externalId: z.string().trim().min(3).max(40),
  outletCode: z.string().trim().min(2).max(10),
  customerName: z.string().trim().max(40).default(""),
  instructions: z.string().trim().max(200).default(""),
  prepMinutes: z.number().int().min(5).max(90).default(20),
  items: z
    .array(z.object({ code: z.string().min(1).max(20), name: z.string().max(80), qty: z.number().int().min(1).max(50), price: z.number().int().min(0), variant: z.string().max(30).optional(), notes: z.string().max(140).optional() }))
    .min(1)
    .max(40),
});
export type AggPayload = z.infer<typeof AggPayload>;

/** Idempotent on (platform, externalId): duplicate webhook deliveries never create a second order. */
export async function ingestAggregatorOrder(db: DB, input: AggPayload, now = new Date()) {
  const p = AggPayload.parse(input);
  const [outlet] = await db.select().from(outlets).where(eq(outlets.code, p.outletCode)).limit(1);
  if (!outlet || !outlet.active) throw new UserError("Unknown outlet code.");
  const [cfg, ops] = await Promise.all([getSetting(db, "aggregators"), getSetting(db, "ops")]);
  if (!cfg[p.platform].enabled) throw new UserError(`${p.platform} is switched off in Settings.`);
  const itemTotal = p.items.reduce((s, i) => s + i.price * i.qty, 0);
  const [row] = await db
    .insert(aggregatorOrders)
    .values({
      outletId: outlet.id,
      platform: p.platform,
      externalId: p.externalId,
      items: p.items,
      customerName: p.customerName,
      instructions: p.instructions,
      itemTotal,
      platformFee: Math.round((itemTotal * cfg[p.platform].commissionPct) / 100),
      acceptBy: new Date(now.getTime() + ops.aggregatorAcceptSeconds * 1000),
      prepMinutes: p.prepMinutes,
      receivedAt: now,
    })
    .onConflictDoNothing({ target: [aggregatorOrders.platform, aggregatorOrders.externalId] })
    .returning();
  if (row) return { order: row, duplicate: false };
  const [existing] = await db.select().from(aggregatorOrders).where(and(eq(aggregatorOrders.platform, p.platform), eq(aggregatorOrders.externalId, p.externalId))).limit(1);
  return { order: existing, duplicate: true };
}

const NAMES = ["Rahul S.", "Priya K.", "Aman G.", "Sneha T.", "Vikas M.", "Neha R.", "Ankit P.", "Pooja D.", "Rohit V.", "Kavya J.", "Saurabh B.", "Ritika A."];
const NOTES = ["", "", "", "Less spicy please", "Extra onion", "No cutlery", "Ring the bell twice", "Make it Jain if possible"];

/** Generates a realistic inbound order (the stand-in for a real integrator such as UrbanPiper). */
export async function simulateAggregatorOrder(db: DB, outletId: string, platform?: "swiggy" | "zomato") {
  const [outlet] = await db.select().from(outlets).where(eq(outlets.id, outletId)).limit(1);
  if (!outlet) throw new UserError("Outlet not found.");
  const items = await db
    .select({ id: menuItems.id, name: menuItems.name, code: menuItems.shortCode, price: menuItems.price, available: itemOutlets.available })
    .from(menuItems)
    .leftJoin(itemOutlets, and(eq(itemOutlets.itemId, menuItems.id), eq(itemOutlets.outletId, outletId)))
    .where(and(eq(menuItems.active, true), eq(menuItems.onAggregators, true)));
  const pool = items.filter((i) => i.available !== false);
  if (!pool.length) throw new UserError("No menu items are listed on aggregators.");
  const vars = await db.select().from(itemVariants).where(inArray(itemVariants.itemId, pool.map((p) => p.id)));
  const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  const n = 1 + Math.floor(Math.random() * 4);
  const lines: AggPayload["items"] = [];
  for (let k = 0; k < n; k++) {
    const it = pick(pool);
    const v = vars.filter((x) => x.itemId === it.id);
    const chosen = v.length ? pick(v) : null;
    lines.push({ code: it.code, name: it.name, qty: Math.random() < 0.8 ? 1 : 2, price: chosen?.price ?? it.price, variant: chosen?.name });
  }
  const pf = platform ?? (Math.random() < 0.5 ? "swiggy" : "zomato");
  const ext = `${pf === "swiggy" ? "SW" : "ZO"}${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1000)}`;
  return ingestAggregatorOrder(db, { platform: pf, externalId: ext, outletCode: outlet.code, customerName: pick(NAMES), instructions: pick(NOTES), prepMinutes: 15 + Math.floor(Math.random() * 4) * 5, items: lines });
}

/** Orders not accepted in time are auto-rejected (as the platforms do). Evaluated lazily on read. */
export async function expireAggregatorOrders(db: DB, outletId: string, now = new Date()) {
  await db.update(aggregatorOrders).set({ status: "auto_rejected", rejectReason: "Not accepted in time" }).where(and(eq(aggregatorOrders.outletId, outletId), eq(aggregatorOrders.status, "placed"), lt(aggregatorOrders.acceptBy, now)));
}

/**
 * Accept: atomically claims the order (placed → accepted, within the window), then creates the POS
 * order, fires KOTs and a 9(5) bill settled to "online" (the platform pays the restaurant later).
 */
export async function acceptAggregatorOrder(db: DB, a: { id: string; prepMinutes?: number; now?: Date }, actor: Actor) {
  const now = a.now ?? new Date();
  const [claimed] = await db
    .update(aggregatorOrders)
    .set({ status: "accepted", acceptedAt: now, ...(a.prepMinutes ? { prepMinutes: a.prepMinutes } : {}) })
    .where(and(eq(aggregatorOrders.id, a.id), eq(aggregatorOrders.status, "placed"), sql`${aggregatorOrders.acceptBy} >= ${now}`))
    .returning();
  if (!claimed) {
    const [cur] = await db.select().from(aggregatorOrders).where(eq(aggregatorOrders.id, a.id)).limit(1);
    if (!cur) throw new UserError("Order not found.");
    if (cur.status === "placed") throw new UserError("Too late: the accept window has passed and the platform auto-rejected it.");
    throw new UserError(`This order is already ${cur.status.replace("_", " ")}.`);
  }
  try {
    const codes = claimed.items.map((i) => i.code);
    const menu = await db.select().from(menuItems).where(inArray(menuItems.shortCode, codes));
    const vars = menu.length ? await db.select().from(itemVariants).where(inArray(itemVariants.itemId, menu.map((m) => m.id))) : [];
    const lines: LineInput[] = claimed.items.map((i) => {
      const m = menu.find((x) => x.shortCode === i.code);
      if (!m) throw new UserError(`Unknown item code ${i.code} from ${claimed.platform}. Map it in the menu first.`);
      const v = vars.filter((x) => x.itemId === m.id);
      const variant = v.length ? (v.find((x) => x.name === i.variant) ?? v[v.length - 1]) : null;
      return { itemId: m.id, variantId: variant?.id ?? null, addonIds: [], qty: i.qty, notes: i.notes ?? "" };
    });
    const order = await openOrder(db, { outletId: claimed.outletId, type: "online", source: claimed.platform, customerName: claimed.customerName, notes: [claimed.platform.toUpperCase(), claimed.externalId, claimed.instructions].filter(Boolean).join(" · "), now }, actor);
    await addItems(db, { orderId: order.id, lines }, actor);
    await fireKot(db, { orderId: order.id, now }, actor);
    const [bill] = await generateBill(db, { orderId: order.id, now }, actor);
    await settleBill(db, { billId: bill.id, tenders: [{ mode: "online", amount: bill.total, reference: `${claimed.platform}:${claimed.externalId}` }], now }, actor);
    await db.update(aggregatorOrders).set({ orderId: order.id }).where(eq(aggregatorOrders.id, claimed.id));
    await audit(db, { userId: actor.userId, userName: actor.userName, outletId: claimed.outletId, action: "online.accept", entity: "aggregator_order", entityId: claimed.id, details: { platform: claimed.platform, ext: claimed.externalId, total: bill.total } });
    return { ...claimed, orderId: order.id };
  } catch (e) {
    await db.update(aggregatorOrders).set({ status: "placed", acceptedAt: null }).where(eq(aggregatorOrders.id, claimed.id));
    throw e;
  }
}

export async function rejectAggregatorOrder(db: DB, a: { id: string; reason: string }, actor: Actor) {
  if (a.reason.trim().length < 2) throw new UserError("Choose a reason.");
  const [r] = await db.update(aggregatorOrders).set({ status: "rejected", rejectReason: a.reason.trim() }).where(and(eq(aggregatorOrders.id, a.id), eq(aggregatorOrders.status, "placed"))).returning();
  if (!r) throw new UserError("Only new orders can be rejected.");
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: r.outletId, action: "online.reject", entity: "aggregator_order", entityId: r.id, details: { platform: r.platform, reason: a.reason } });
}

const RIDERS = ["Ravi (rider)", "Imran (rider)", "Sunil (rider)", "Deepak (rider)", "Arjun (rider)"];

/** Food ready → picked up → delivered (the platform statuses the kitchen and counter update). */
export async function advanceAggregatorOrder(db: DB, a: { id: string; to: "ready" | "picked_up" | "delivered" }, actor: Actor) {
  const from = { ready: "accepted", picked_up: "ready", delivered: "picked_up" } as const;
  const now = new Date();
  const set: Partial<typeof aggregatorOrders.$inferInsert> = { status: a.to };
  if (a.to === "ready") Object.assign(set, { readyAt: now, riderName: RIDERS[Math.floor(Math.random() * RIDERS.length)] });
  if (a.to === "picked_up") set.pickedAt = now;
  const [r] = await db.update(aggregatorOrders).set(set).where(and(eq(aggregatorOrders.id, a.id), eq(aggregatorOrders.status, from[a.to]))).returning();
  if (!r) throw new UserError("The order is not in the right state for that step.");
  if (a.to === "ready" && r.orderId) await db.update(kots).set({ status: "ready", readyAt: now }).where(and(eq(kots.orderId, r.orderId), inArray(kots.status, ["new", "preparing"])));
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: r.outletId, action: `online.${a.to}`, entity: "aggregator_order", entityId: r.id });
  return r;
}

export async function listAggregatorOrders(db: DB, outletId: string, limit = 60) {
  await expireAggregatorOrders(db, outletId);
  return db.select().from(aggregatorOrders).where(eq(aggregatorOrders.outletId, outletId)).orderBy(desc(aggregatorOrders.receivedAt)).limit(limit);
}

// ---------------- QR table ordering ----------------

export const QrOrderInput = z.object({
  items: z
    .array(z.object({ itemId: z.uuid(), variantId: z.uuid().nullish(), addonIds: z.array(z.uuid()).max(12).default([]), qty: z.number().int().min(1).max(20), notes: z.string().trim().max(140).default("") }))
    .min(1, "Your cart is empty.")
    .max(30),
  guestName: z.string().trim().max(40).default(""),
  guestPhone: z.string().trim().max(15).default(""),
});

/** A guest's order from the table QR: waits for staff to accept (or goes straight to the kitchen if the outlet enabled auto-accept). */
export async function placeQrOrder(db: DB, a: { tableId: string; input: z.input<typeof QrOrderInput>; ipHash: string }) {
  const ops = await getSetting(db, "ops");
  if (!ops.qrOrderingEnabled) throw new UserError("Ordering from the table is switched off. Please call a waiter.");
  const input = QrOrderInput.parse(a.input);
  const [t] = await db.select().from(tables).where(eq(tables.id, a.tableId)).limit(1);
  if (!t || !t.active) throw new UserError("This table QR is not valid.");
  // Validates availability and add-on rules up front, so the guest gets an immediate answer.
  await resolveLines(db, t.outletId, input.items.map((i) => ({ ...i, variantId: i.variantId ?? null })));
  const pending = await db.select({ n: sql<number>`count(*)::int` }).from(qrOrders).where(and(eq(qrOrders.tableId, t.id), eq(qrOrders.status, "pending")));
  if ((pending[0]?.n ?? 0) >= 3) throw new UserError("You already have orders waiting for confirmation. A waiter will be with you shortly.");
  const [q] = await db
    .insert(qrOrders)
    .values({ outletId: t.outletId, tableId: t.id, items: input.items as QrItem[], guestName: input.guestName, guestPhone: input.guestPhone.replace(/\D/g, "").slice(-10), ipHash: a.ipHash })
    .returning();
  if (ops.qrAutoAccept) {
    try {
      await acceptQrOrder(db, { id: q.id }, { userId: null, userName: "QR auto-accept" });
    } catch {
      // Stays pending for staff if auto-accept fails (e.g. bill already printed).
    }
  }
  return q;
}

export async function acceptQrOrder(db: DB, a: { id: string }, actor: Actor) {
  const [claimed] = await db.update(qrOrders).set({ status: "accepted", decidedBy: actor.userId, decidedAt: new Date() }).where(and(eq(qrOrders.id, a.id), eq(qrOrders.status, "pending"))).returning();
  if (!claimed) throw new UserError("This QR order was already handled.");
  try {
    let order = await runningOrderForTable(db, claimed.tableId);
    if (order && order.status === "billed") throw new UserError("The bill for this table is already printed. Reopen it to add the guest's items.");
    if (!order) order = await openOrder(db, { outletId: claimed.outletId, type: "dine_in", source: "qr", tableId: claimed.tableId, customerName: claimed.guestName, customerPhone: claimed.guestPhone }, actor);
    await addItems(db, { orderId: order.id, lines: claimed.items.map((i) => ({ itemId: i.itemId, variantId: i.variantId ?? null, addonIds: i.addonIds ?? [], qty: i.qty, notes: i.notes ?? "" })) }, actor);
    await fireKot(db, { orderId: order.id }, actor);
    await db.update(qrOrders).set({ orderId: order.id }).where(eq(qrOrders.id, claimed.id));
    await audit(db, { userId: actor.userId, userName: actor.userName, outletId: claimed.outletId, action: "qr.accept", entity: "qr_order", entityId: claimed.id, details: { items: claimed.items.length } });
    return order;
  } catch (e) {
    await db.update(qrOrders).set({ status: "pending", decidedBy: null, decidedAt: null }).where(eq(qrOrders.id, claimed.id));
    throw e;
  }
}

export async function rejectQrOrder(db: DB, a: { id: string; reason: string }, actor: Actor) {
  const [r] = await db.update(qrOrders).set({ status: "rejected", rejectReason: a.reason.trim().slice(0, 80), decidedBy: actor.userId, decidedAt: new Date() }).where(and(eq(qrOrders.id, a.id), eq(qrOrders.status, "pending"))).returning();
  if (!r) throw new UserError("This QR order was already handled.");
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: r.outletId, action: "qr.reject", entity: "qr_order", entityId: r.id, details: { reason: a.reason } });
}

/** "Call waiter" / "Bring the bill" / "Water" from the table QR (deduplicated while one is open). */
export async function createTableRequest(db: DB, a: { tableId: string; kind: "waiter" | "bill" | "water" }) {
  const [t] = await db.select().from(tables).where(eq(tables.id, a.tableId)).limit(1);
  if (!t) throw new UserError("Table not found.");
  const open = await db.select({ id: tableRequests.id }).from(tableRequests).where(and(eq(tableRequests.tableId, t.id), eq(tableRequests.kind, a.kind), eq(tableRequests.status, "open"))).limit(1);
  if (open.length) return open[0];
  const [r] = await db.insert(tableRequests).values({ outletId: t.outletId, tableId: t.id, kind: a.kind }).returning();
  return r;
}

export async function closeTableRequest(db: DB, a: { id: string }, actor: Actor) {
  await db.update(tableRequests).set({ status: "done", doneBy: actor.userId }).where(and(eq(tableRequests.id, a.id), eq(tableRequests.status, "open")));
}
