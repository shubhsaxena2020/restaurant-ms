import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { addonGroups, addons, billItems, bills, customers, floors, itemAddonGroups, itemOutlets, itemVariants, kots, menuCategories, menuItems, orderItems, orders, outlets, payments, qrOrders, reservations, tableRequests, tables, users } from "@/db/schema";

// ---------------- Menu catalog (POS, captain, QR menu) ----------------

export type CatalogItem = {
  id: string;
  code: string;
  name: string;
  description: string;
  foodType: "veg" | "nonveg" | "egg";
  price: number;
  categoryId: string;
  available: boolean;
  variants: { id: string; name: string; price: number }[];
  addonGroups: { id: string; name: string; min: number; max: number; addons: { id: string; name: string; price: number; foodType: string }[] }[];
};
export type Catalog = { categories: { id: string; name: string }[]; items: CatalogItem[] };

const catalogCache = new Map<string, { at: number; value: Catalog }>();
const CATALOG_TTL = 20_000;

export function invalidateCatalog() {
  catalogCache.clear();
}

/** Menu as seen by one outlet: outlet prices and availability (86) applied. Cached per instance for 20 s. */
export async function loadCatalog(db: DB, outletId: string, opts: { includeUnavailable?: boolean } = {}): Promise<Catalog> {
  const key = `${outletId}:${opts.includeUnavailable ? 1 : 0}`;
  const hit = catalogCache.get(key);
  if (hit && Date.now() - hit.at < CATALOG_TTL) return hit.value;
  const [cats, items, vars, links, groups, ads, ov] = await Promise.all([
    db.select().from(menuCategories).where(eq(menuCategories.active, true)).orderBy(asc(menuCategories.sort)),
    db.select().from(menuItems).where(eq(menuItems.active, true)).orderBy(asc(menuItems.sort)),
    db.select().from(itemVariants).orderBy(asc(itemVariants.sort)),
    db.select().from(itemAddonGroups),
    db.select().from(addonGroups),
    db.select().from(addons).where(eq(addons.active, true)),
    db.select().from(itemOutlets).where(eq(itemOutlets.outletId, outletId)),
  ]);
  const ovMap = new Map(ov.map((o) => [o.itemId, o]));
  const activeCats = new Set(cats.map((c) => c.id));
  const value: Catalog = {
    categories: cats.map((c) => ({ id: c.id, name: c.name })),
    items: items
      .filter((i) => activeCats.has(i.categoryId))
      .map((i) => {
        const o = ovMap.get(i.id);
        return {
          id: i.id,
          code: i.shortCode,
          name: i.name,
          description: i.description,
          foodType: i.foodType,
          price: o?.priceOverride ?? i.price,
          categoryId: i.categoryId,
          available: o ? o.available : true,
          variants: vars.filter((v) => v.itemId === i.id).map((v) => ({ id: v.id, name: v.name, price: v.price })),
          addonGroups: links
            .filter((l) => l.itemId === i.id)
            .map((l) => groups.find((g) => g.id === l.groupId)!)
            .filter(Boolean)
            .map((g) => ({ id: g.id, name: g.name, min: g.minSelect, max: g.maxSelect, addons: ads.filter((a) => a.groupId === g.id).map((a) => ({ id: a.id, name: a.name, price: a.price, foodType: a.foodType })) })),
        };
      })
      .filter((i) => opts.includeUnavailable || i.available),
  };
  catalogCache.set(key, { at: Date.now(), value });
  return value;
}

// ---------------- Floor ----------------

export type FloorTable = {
  id: string;
  name: string;
  seats: number;
  floorId: string;
  status: "free" | "occupied" | "billed" | "cleaning" | "reserved";
  orderId: string | null;
  orderNo: number | null;
  guests: number;
  since: string | null;
  amount: number;
  readyItems: number;
  unsent: number;
  captain: string | null;
  reservation: { name: string; at: string; party: number } | null;
  requests: { id: string; kind: string }[];
  pendingQr: number;
};

export async function loadFloor(db: DB, outletId: string) {
  const now = new Date();
  const [fl, tbls, running, resv, reqs, qr] = await Promise.all([
    db.select().from(floors).where(eq(floors.outletId, outletId)).orderBy(asc(floors.sort)),
    db.select().from(tables).where(and(eq(tables.outletId, outletId), eq(tables.active, true))).orderBy(asc(tables.sort)),
    db
      .select({
        id: orders.id,
        tableId: orders.tableId,
        number: orders.number,
        status: orders.status,
        guests: orders.guests,
        createdAt: orders.createdAt,
        captain: users.name,
        amount: sql<number>`coalesce((select sum(case when oi.complimentary then 0 else (oi.unit_price + oi.addon_total) * oi.qty end) from order_items oi where oi.order_id = ${orders.id} and oi.status <> 'cancelled'),0)::int`,
        ready: sql<number>`(select count(*) from order_items oi where oi.order_id = ${orders.id} and oi.status = 'ready')::int`,
        unsent: sql<number>`(select count(*) from order_items oi where oi.order_id = ${orders.id} and oi.status = 'new')::int`,
      })
      .from(orders)
      .leftJoin(users, eq(users.id, orders.captainId))
      .where(and(eq(orders.outletId, outletId), inArray(orders.status, ["open", "billed"]))),
    db
      .select()
      .from(reservations)
      .where(and(eq(reservations.outletId, outletId), eq(reservations.status, "booked"), gte(reservations.at, new Date(now.getTime() - 30 * 60_000)), lte(reservations.at, new Date(now.getTime() + 90 * 60_000)))),
    db.select().from(tableRequests).where(and(eq(tableRequests.outletId, outletId), eq(tableRequests.status, "open"))),
    db.select({ tableId: qrOrders.tableId, n: sql<number>`count(*)::int` }).from(qrOrders).where(and(eq(qrOrders.outletId, outletId), eq(qrOrders.status, "pending"))).groupBy(qrOrders.tableId),
  ]);
  const out: FloorTable[] = tbls.map((t) => {
    const o = running.find((r) => r.tableId === t.id);
    const r = resv.find((x) => x.tableId === t.id);
    const status: FloorTable["status"] = o ? (o.status === "billed" ? "billed" : "occupied") : t.cleaningSince ? "cleaning" : r ? "reserved" : "free";
    return {
      id: t.id,
      name: t.name,
      seats: t.seats,
      floorId: t.floorId,
      status,
      orderId: o?.id ?? null,
      orderNo: o?.number ?? null,
      guests: o?.guests ?? 0,
      since: o?.createdAt.toISOString() ?? t.cleaningSince?.toISOString() ?? null,
      amount: o?.amount ?? 0,
      readyItems: o?.ready ?? 0,
      unsent: o?.unsent ?? 0,
      captain: o?.captain ?? null,
      reservation: r ? { name: r.name, at: r.at.toISOString(), party: r.partySize } : null,
      requests: reqs.filter((q) => q.tableId === t.id).map((q) => ({ id: q.id, kind: q.kind })),
      pendingQr: qr.find((q) => q.tableId === t.id)?.n ?? 0,
    };
  });
  const counterOrders = running.filter((r) => !r.tableId);
  return { floors: fl.map((f) => ({ id: f.id, name: f.name })), tables: out, counterOrders: counterOrders.length };
}

// ---------------- One order ----------------

export async function loadOrder(db: DB, orderId: string) {
  const [o] = await db
    .select({ o: orders, table: tables.name, captain: users.name, outletName: outlets.name })
    .from(orders)
    .leftJoin(tables, eq(tables.id, orders.tableId))
    .leftJoin(users, eq(users.id, orders.captainId))
    .innerJoin(outlets, eq(outlets.id, orders.outletId))
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!o) return null;
  const [items, kotRows, billRows, customer] = await Promise.all([
    db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(asc(orderItems.createdAt)),
    db.select().from(kots).where(eq(kots.orderId, orderId)).orderBy(asc(kots.createdAt)),
    db.select().from(bills).where(eq(bills.orderId, orderId)).orderBy(asc(bills.createdAt)),
    o.o.customerId ? db.select().from(customers).where(eq(customers.id, o.o.customerId)).limit(1) : Promise.resolve([]),
  ]);
  const billIds = billRows.map((b) => b.id);
  const [bItems, pays] = billIds.length
    ? await Promise.all([db.select().from(billItems).where(inArray(billItems.billId, billIds)), db.select().from(payments).where(inArray(payments.billId, billIds))])
    : [[], []];
  return { ...o.o, tableName: o.table, captainName: o.captain, outletName: o.outletName, items, kots: kotRows, bills: billRows.map((b) => ({ ...b, items: bItems.filter((i) => i.billId === b.id), payments: pays.filter((p) => p.billId === b.id) })), customer: customer[0] ?? null };
}
export type OrderView = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;

/** Running counter orders (takeaway / delivery / online) for the POS side list. */
export async function loadRunningCounterOrders(db: DB, outletId: string) {
  return db
    .select({ id: orders.id, number: orders.number, type: orders.type, source: orders.source, status: orders.status, createdAt: orders.createdAt, customerName: orders.customerName, table: tables.name })
    .from(orders)
    .leftJoin(tables, eq(tables.id, orders.tableId))
    .where(and(eq(orders.outletId, outletId), inArray(orders.status, ["open", "billed"])))
    .orderBy(desc(orders.createdAt))
    .limit(60);
}

export async function pendingOnlineCount(db: DB, outletId: string): Promise<number> {
  const [a, q] = await Promise.all([
    db.execute(sql`select count(*)::int as n from aggregator_orders where outlet_id = ${outletId} and status = 'placed' and accept_by >= now()`),
    db.select({ n: sql<number>`count(*)::int` }).from(qrOrders).where(and(eq(qrOrders.outletId, outletId), eq(qrOrders.status, "pending"))),
  ]);
  const an = (Array.isArray(a) ? a : (a as { rows: { n: number }[] }).rows)[0] as { n: number } | undefined;
  return (an?.n ?? 0) + (q[0]?.n ?? 0);
}

