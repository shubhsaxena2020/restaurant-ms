import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor, Tx } from "@/db";
import { nextCounter, rowsOf } from "@/db";
import { addons, itemAddonGroups, itemOutlets, itemVariants, kots, menuCategories, menuItems, orderItems, orders, stations, tables } from "@/db/schema";
import { audit } from "@/lib/audit";
import { UserError } from "@/lib/errors";
import { getSetting } from "@/lib/settings";
import { bizDate, isUniqueViolation, type Actor } from "./common";
import { applyStock, computeNeeds, loadRecipes, stockLevels } from "./inventory-core";

export const LineInput = z.object({
  itemId: z.uuid(),
  variantId: z.uuid().nullish(),
  addonIds: z.array(z.uuid()).max(12).default([]),
  qty: z.number().int().min(1).max(99),
  notes: z.string().trim().max(140).default(""),
});
export type LineInput = z.infer<typeof LineInput>;

type OrderRow = typeof orders.$inferSelect;

export async function lockOrder(tx: Tx, orderId: string): Promise<OrderRow> {
  const res = await tx.execute(sql`select id from orders where id = ${orderId} for update`);
  if (!rowsOf(res).length) throw new UserError("Order not found.");
  const [o] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  return o;
}

/** Opens a new order. Dine-in needs a free table: the partial unique index guarantees one running order per table. */
export async function openOrder(
  db: DB,
  a: { outletId: string; type: OrderRow["type"]; source: OrderRow["source"]; tableId?: string | null; guests?: number; captainId?: string | null; customerId?: string | null; customerName?: string; customerPhone?: string; deliveryAddress?: string; notes?: string; now?: Date },
  actor: Actor,
): Promise<OrderRow> {
  if (a.type === "dine_in" && !a.tableId) throw new UserError("Pick a table for a dine-in order.");
  if (a.tableId) {
    const [t] = await db.select().from(tables).where(eq(tables.id, a.tableId)).limit(1);
    if (!t || !t.active || t.outletId !== a.outletId) throw new UserError("That table does not exist in this outlet.");
  }
  const date = await bizDate(db, a.now);
  try {
    return await db.transaction(async (tx) => {
      const number = await nextCounter(tx, `ord:${a.outletId}:${date}`);
      const [o] = await tx
        .insert(orders)
        .values({
          outletId: a.outletId,
          number,
          businessDate: date,
          type: a.type,
          source: a.source,
          tableId: a.tableId ?? null,
          guests: Math.max(0, Math.min(99, a.guests ?? 0)),
          captainId: a.captainId ?? null,
          customerId: a.customerId ?? null,
          customerName: a.customerName ?? "",
          customerPhone: a.customerPhone ?? "",
          deliveryAddress: a.deliveryAddress ?? "",
          notes: a.notes ?? "",
          createdBy: actor.userId,
        })
        .returning();
      if (a.tableId) await tx.update(tables).set({ cleaningSince: null }).where(eq(tables.id, a.tableId));
      return o;
    });
  } catch (e) {
    if (isUniqueViolation(e, "orders_table_running_uq")) throw new UserError("This table was just opened on another device. Refresh and pick another table.");
    throw e;
  }
}

/** Running order on a table, if any. */
export async function runningOrderForTable(db: Executor, tableId: string) {
  const [o] = await db.select().from(orders).where(and(eq(orders.tableId, tableId), inArray(orders.status, ["open", "billed"]))).limit(1);
  return o ?? null;
}

/** Validates lines against the menu (active, available at the outlet, add-on rules) and snapshots names/prices. */
export async function resolveLines(db: Executor, outletId: string, lines: LineInput[]) {
  if (!lines.length) throw new UserError("Add at least one item.");
  const itemIds = [...new Set(lines.map((l) => l.itemId))];
  const [items, variants, overrides, groups, cats] = await Promise.all([
    db.select().from(menuItems).where(inArray(menuItems.id, itemIds)),
    db.select().from(itemVariants).where(inArray(itemVariants.itemId, itemIds)),
    db.select().from(itemOutlets).where(and(inArray(itemOutlets.itemId, itemIds), eq(itemOutlets.outletId, outletId))),
    db.select().from(itemAddonGroups).where(inArray(itemAddonGroups.itemId, itemIds)),
    db.select({ id: menuCategories.id, stationCode: menuCategories.stationCode }).from(menuCategories),
  ]);
  const addonIds = [...new Set(lines.flatMap((l) => l.addonIds))];
  const addonRows = addonIds.length ? await db.select().from(addons).where(inArray(addons.id, addonIds)) : [];
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const catStation = new Map(cats.map((c) => [c.id, c.stationCode]));
  return lines.map((l) => {
    const it = itemMap.get(l.itemId);
    if (!it || !it.active) throw new UserError("An item in this order is no longer on the menu.");
    const ov = overrides.find((o) => o.itemId === it.id);
    if (ov && !ov.available) throw new UserError(`${it.name} is out of stock at this outlet.`);
    const itemVars = variants.filter((v) => v.itemId === it.id);
    let unitPrice = ov?.priceOverride ?? it.price;
    let variantName = "";
    let recipeFactor = 1;
    if (itemVars.length) {
      const v = itemVars.find((x) => x.id === l.variantId);
      if (!v) throw new UserError(`Choose a portion for ${it.name}.`);
      unitPrice = v.price;
      variantName = v.name;
      recipeFactor = v.recipeFactor;
    } else if (l.variantId) throw new UserError(`${it.name} has no portions.`);
    const allowedGroups = new Set(groups.filter((g) => g.itemId === it.id).map((g) => g.groupId));
    const chosen = l.addonIds.map((id) => {
      const ad = addonRows.find((x) => x.id === id);
      if (!ad || !ad.active || !allowedGroups.has(ad.groupId)) throw new UserError(`An add-on is not available for ${it.name}.`);
      return ad;
    });
    const addonTotal = chosen.reduce((s, x) => s + x.price, 0);
    return {
      itemId: it.id,
      variantId: l.variantId ?? null,
      name: it.name,
      variantName,
      qty: l.qty,
      unitPrice,
      addons: chosen.map((x) => ({ id: x.id, name: x.name, price: x.price })),
      addonTotal,
      notes: l.notes,
      stationCode: it.stationCode ?? catStation.get(it.categoryId) ?? "KITCHEN",
      taxGroupId: it.taxGroupId,
      recipeFactor,
      prepMinutes: it.prepMinutes,
    };
  });
}

/** Adds unsent items to an open order (they go to the kitchen with the next KOT). */
export async function addItems(db: DB, a: { orderId: string; lines: LineInput[] }, actor: Actor) {
  const [o] = await db.select().from(orders).where(eq(orders.id, a.orderId)).limit(1);
  if (!o) throw new UserError("Order not found.");
  if (o.status !== "open") throw new UserError(o.status === "billed" ? "The bill is already printed. Ask a manager to reopen it to add items." : "This order is closed.");
  const resolved = await resolveLines(db, o.outletId, a.lines);
  const ops = await getSetting(db, "ops");
  if (ops.blockWhenNoStock) await assertStock(db, o.outletId, resolved);
  return db.insert(orderItems).values(resolved.map(({ recipeFactor: _rf, prepMinutes: _pm, ...r }) => ({ ...r, orderId: o.id, status: "new" as const, createdBy: actor.userId }))).returning();
}

async function assertStock(db: Executor, outletId: string, lines: { itemId: string; recipeFactor: number; addons: { id: string }[]; qty: number; name: string }[]) {
  const recipes = await loadRecipes(db, lines.map((l) => l.itemId), lines.flatMap((l) => l.addons.map((x) => x.id)));
  const needs = computeNeeds(lines.map((l) => ({ itemId: l.itemId, recipeFactor: l.recipeFactor, addonIds: l.addons.map((x) => x.id), qty: l.qty })), recipes);
  const levels = await stockLevels(db, outletId, [...needs.keys()]);
  for (const [ing, need] of needs) if ((levels.get(ing) ?? 0) < need) throw new UserError("Not enough stock for this order (the outlet blocks orders without stock).");
}

/** Station each KOT goes to: the item's station code if the outlet has it, else the outlet's default station. */
export function routeStation(code: string, outletStations: { code: string; isDefault: boolean; active: boolean }[]): string {
  const active = outletStations.filter((s) => s.active);
  if (active.some((s) => s.code === code)) return code;
  return (active.find((s) => s.isDefault) ?? active[0])?.code ?? code;
}

/**
 * Sends every unsent item to the kitchen: one KOT per station, numbered per outlet per business
 * day from an atomic counter. Deducts stock by recipe. The order row is locked so two devices
 * pressing "Send KOT" together cannot send the same items twice.
 */
export async function fireKot(db: DB, a: { orderId: string; now?: Date }, actor: Actor) {
  const date = await bizDate(db, a.now);
  const result = await db.transaction(async (tx) => {
    const o = await lockOrder(tx, a.orderId);
    if (o.status !== "open") throw new UserError("This order is not open.");
    const pending = await tx.select().from(orderItems).where(and(eq(orderItems.orderId, o.id), eq(orderItems.status, "new"))).orderBy(asc(orderItems.createdAt));
    if (!pending.length) return { kots: [] as (typeof kots.$inferSelect)[], order: o };
    const outletStations = await tx.select().from(stations).where(eq(stations.outletId, o.outletId));
    const groups = new Map<string, typeof pending>();
    for (const it of pending) {
      const st = routeStation(it.stationCode, outletStations);
      (groups.get(st) ?? groups.set(st, []).get(st)!).push(it);
    }
    const created: (typeof kots.$inferSelect)[] = [];
    for (const [stationCode, items] of groups) {
      const number = await nextCounter(tx, `kot:${o.outletId}:${date}`);
      const [k] = await tx.insert(kots).values({ outletId: o.outletId, orderId: o.id, businessDate: date, number, stationCode, createdBy: actor.userId }).returning();
      await tx
        .update(orderItems)
        .set({ kotId: k.id, status: "sent", stockDeducted: true })
        .where(inArray(orderItems.id, items.map((i) => i.id)));
      created.push(k);
    }
    // Stock: recipe × variant factor (+ add-on recipes).
    const variantIds = pending.map((p) => p.variantId).filter((v): v is string => Boolean(v));
    const factors = variantIds.length ? await tx.select({ id: itemVariants.id, f: itemVariants.recipeFactor }).from(itemVariants).where(inArray(itemVariants.id, variantIds)) : [];
    const fmap = new Map(factors.map((f) => [f.id, f.f]));
    const lines = pending.map((p) => ({ itemId: p.itemId, recipeFactor: p.variantId ? (fmap.get(p.variantId) ?? 1) : 1, addonIds: p.addons.map((x) => x.id), qty: p.qty }));
    const needs = computeNeeds(lines, await loadRecipes(tx, lines.map((l) => l.itemId), lines.flatMap((l) => l.addonIds)));
    await applyStock(tx, { outletId: o.outletId, changes: new Map([...needs].map(([k, v]) => [k, -v])), kind: "sale", refType: "order", refId: o.id, by: actor.userId, businessDate: date });
    return { kots: created, order: o };
  });
  if (result.kots.length) await audit(db, { userId: actor.userId, userName: actor.userName, outletId: result.order.outletId, action: "kot.fire", entity: "order", entityId: a.orderId, details: { kots: result.kots.map((k) => k.number) } });
  return result.kots;
}

/**
 * Cancels one order item. Unsent items simply disappear from the order. Sent items print a cancel
 * KOT; if the kitchen had not started, the stock is returned, otherwise it is booked as wastage.
 */
export async function cancelItem(db: DB, a: { orderItemId: string; reason: string; allowSent: boolean; now?: Date }, actor: Actor) {
  if (a.reason.trim().length < 2) throw new UserError("Choose a reason for cancelling.");
  const date = await bizDate(db, a.now);
  const out = await db.transaction(async (tx) => {
    const [it] = await tx.select().from(orderItems).where(eq(orderItems.id, a.orderItemId)).limit(1);
    if (!it) throw new UserError("Item not found.");
    const o = await lockOrder(tx, it.orderId);
    if (o.status !== "open") throw new UserError("The bill is already printed. Reopen it first.");
    if (it.status === "cancelled") throw new UserError("Already cancelled.");
    if (it.status === "new") {
      await tx.update(orderItems).set({ status: "cancelled", cancelReason: a.reason, cancelledBy: actor.userId }).where(eq(orderItems.id, it.id));
      return { o, it, sent: false, started: false };
    }
    if (!a.allowSent) throw new UserError("This item was already sent to the kitchen. A manager must cancel it.");
    const [k] = it.kotId ? await tx.select().from(kots).where(eq(kots.id, it.kotId)).limit(1) : [undefined];
    const started = Boolean(k && k.status !== "new");
    const number = await nextCounter(tx, `kot:${o.outletId}:${date}`);
    const [ck] = await tx.insert(kots).values({ outletId: o.outletId, orderId: o.id, businessDate: date, number, stationCode: k?.stationCode ?? it.stationCode, kind: "cancel", createdBy: actor.userId }).returning();
    await tx.update(orderItems).set({ status: "cancelled", cancelReason: a.reason, cancelledBy: actor.userId, cancelledAfterKot: true, cancelKotId: ck.id }).where(eq(orderItems.id, it.id));
    if (it.stockDeducted) {
      const [v] = it.variantId ? await tx.select({ f: itemVariants.recipeFactor }).from(itemVariants).where(eq(itemVariants.id, it.variantId)).limit(1) : [undefined];
      const line = { itemId: it.itemId, recipeFactor: v?.f ?? 1, addonIds: it.addons.map((x) => x.id), qty: it.qty };
      const needs = computeNeeds([line], await loadRecipes(tx, [it.itemId], line.addonIds));
      // Return the stock; if cooking had started it is consumed again as wastage (so wastage reports show it).
      await applyStock(tx, { outletId: o.outletId, changes: needs, kind: "reversal", refType: "order_item", refId: it.id, by: actor.userId, businessDate: date });
      if (started)
        await applyStock(tx, { outletId: o.outletId, changes: new Map([...needs].map(([k2, q]) => [k2, -q])), kind: "wastage", refType: "order_item", refId: it.id, reason: `Cancelled after cooking: ${a.reason}`, by: actor.userId, businessDate: date });
    }
    // If every item on the original KOT is now cancelled, close that ticket on the KDS.
    if (k) {
      const live = await tx.select({ id: orderItems.id }).from(orderItems).where(and(eq(orderItems.kotId, k.id), ne(orderItems.status, "cancelled"))).limit(1);
      if (!live.length) await tx.update(kots).set({ status: "cancelled" }).where(eq(kots.id, k.id));
    }
    return { o, it, sent: true, started };
  });
  await audit(db, {
    userId: actor.userId,
    userName: actor.userName,
    outletId: out.o.outletId,
    action: out.sent ? "order.cancel_after_kot" : "order.cancel_item",
    entity: "order",
    entityId: out.o.id,
    details: { item: out.it.name, qty: out.it.qty, value: (out.it.unitPrice + out.it.addonTotal) * out.it.qty, reason: a.reason, cooking_started: out.started },
  });
  return out;
}

/** Changes the quantity of an unsent item (captain/cashier fixing a punch before sending). */
export async function setUnsentQty(db: DB, a: { orderItemId: string; qty: number }, actor: Actor) {
  const [it] = await db.select().from(orderItems).where(eq(orderItems.id, a.orderItemId)).limit(1);
  if (!it || it.status !== "new") throw new UserError("Only items not yet sent to the kitchen can be changed.");
  if (a.qty <= 0) return cancelItem(db, { orderItemId: it.id, reason: "Removed before sending", allowSent: false }, actor);
  await db.update(orderItems).set({ qty: Math.min(99, a.qty) }).where(and(eq(orderItems.id, it.id), eq(orderItems.status, "new")));
}

export async function setComplimentary(db: DB, a: { orderItemId: string; reason: string; on: boolean }, actor: Actor) {
  if (a.on && a.reason.trim().length < 2) throw new UserError("Choose a reason for the complimentary item.");
  const [it] = await db.select().from(orderItems).where(eq(orderItems.id, a.orderItemId)).limit(1);
  if (!it || it.status === "cancelled") throw new UserError("Item not found.");
  const [o] = await db.select().from(orders).where(eq(orders.id, it.orderId)).limit(1);
  if (o.status !== "open") throw new UserError("Reopen the bill first.");
  await db.update(orderItems).set({ complimentary: a.on, ncReason: a.on ? a.reason : "" }).where(eq(orderItems.id, it.id));
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: o.outletId, action: a.on ? "order.complimentary" : "order.complimentary_removed", entity: "order", entityId: o.id, details: { item: it.name, qty: it.qty, value: (it.unitPrice + it.addonTotal) * it.qty, reason: a.reason } });
}

/** Moves a running order to another (free) table. */
export async function moveTable(db: DB, a: { orderId: string; toTableId: string }, actor: Actor) {
  try {
    const o = await db.transaction(async (tx) => {
      const o = await lockOrder(tx, a.orderId);
      if (!["open", "billed"].includes(o.status)) throw new UserError("This order is closed.");
      const [t] = await tx.select().from(tables).where(eq(tables.id, a.toTableId)).limit(1);
      if (!t || t.outletId !== o.outletId || !t.active) throw new UserError("Pick a table in this outlet.");
      await tx.update(orders).set({ tableId: t.id, type: "dine_in" }).where(eq(orders.id, o.id));
      if (o.tableId) await tx.update(tables).set({ cleaningSince: new Date() }).where(eq(tables.id, o.tableId));
      return o;
    });
    await audit(db, { userId: actor.userId, userName: actor.userName, outletId: o.outletId, action: "order.move_table", entity: "order", entityId: o.id, details: { from: o.tableId, to: a.toTableId } });
  } catch (e) {
    if (isUniqueViolation(e, "orders_table_running_uq")) throw new UserError("That table already has a running order. Use Merge instead.");
    throw e;
  }
}

/** Merges the source order (and its KOTs) into the target; the source table becomes free. */
export async function mergeOrders(db: DB, a: { targetOrderId: string; sourceOrderId: string }, actor: Actor) {
  if (a.targetOrderId === a.sourceOrderId) throw new UserError("Pick two different orders.");
  const r = await db.transaction(async (tx) => {
    // Lock in a stable order to avoid deadlocks when two devices merge the same pair.
    const [first, second] = [a.targetOrderId, a.sourceOrderId].sort();
    const o1 = await lockOrder(tx, first);
    const o2 = await lockOrder(tx, second);
    const target = o1.id === a.targetOrderId ? o1 : o2;
    const source = o1.id === a.sourceOrderId ? o1 : o2;
    if (target.outletId !== source.outletId) throw new UserError("Orders are in different outlets.");
    if (target.status !== "open" || source.status !== "open") throw new UserError("Both orders must be open (not billed) to merge.");
    await tx.update(orderItems).set({ orderId: target.id }).where(eq(orderItems.orderId, source.id));
    await tx.update(kots).set({ orderId: target.id }).where(eq(kots.orderId, source.id));
    await tx.update(orders).set({ status: "merged", mergedInto: target.id, closedAt: new Date() }).where(eq(orders.id, source.id));
    await tx.update(orders).set({ guests: target.guests + source.guests }).where(eq(orders.id, target.id));
    return { target, source };
  });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: r.target.outletId, action: "order.merge", entity: "order", entityId: r.target.id, details: { from_order: r.source.number } });
}

/** Cancels a whole order. Only allowed when nothing is left uncancelled, or by a manager (each sent item is cancelled with the reason). */
export async function cancelOrder(db: DB, a: { orderId: string; reason: string; allowSent: boolean }, actor: Actor) {
  const items = await db.select().from(orderItems).where(and(eq(orderItems.orderId, a.orderId), ne(orderItems.status, "cancelled")));
  // Check first, so a captain can never leave an order half-cancelled.
  if (!a.allowSent && items.some((i) => i.status !== "new")) throw new UserError("Some items were already sent to the kitchen. A manager must cancel this order.");
  for (const it of items) await cancelItem(db, { orderItemId: it.id, reason: a.reason, allowSent: a.allowSent }, actor);
  const [o] = await db
    .update(orders)
    .set({ status: "cancelled", closedAt: new Date() })
    .where(and(eq(orders.id, a.orderId), eq(orders.status, "open")))
    .returning();
  if (!o) throw new UserError("Only open orders can be cancelled.");
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: o.outletId, action: "order.cancel", entity: "order", entityId: o.id, details: { reason: a.reason, items: items.length } });
  return o;
}

export async function setGuests(db: DB, a: { orderId: string; guests: number }) {
  await db.update(orders).set({ guests: Math.max(0, Math.min(99, a.guests)) }).where(and(eq(orders.id, a.orderId), inArray(orders.status, ["open", "billed"])));
}

/** Items still waiting for a KOT, per order (to warn before billing). */
export async function unsentCount(db: Executor, orderId: string): Promise<number> {
  const rows = await db.select({ n: sql<number>`count(*)::int` }).from(orderItems).where(and(eq(orderItems.orderId, orderId), eq(orderItems.status, "new")));
  return rows[0]?.n ?? 0;
}

export async function markServed(db: DB, a: { orderId: string }) {
  await db.update(orderItems).set({ status: "served" }).where(and(eq(orderItems.orderId, a.orderId), eq(orderItems.status, "ready")));
  await db.update(kots).set({ status: "served" }).where(and(eq(kots.orderId, a.orderId), eq(kots.status, "ready")));
}

export async function markTableClean(db: DB, tableId: string) {
  await db.update(tables).set({ cleaningSince: null }).where(eq(tables.id, tableId));
}

