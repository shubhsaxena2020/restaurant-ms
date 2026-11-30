import { and, asc, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { kots, orderItems, orders, tables } from "@/db/schema";
import { UserError } from "@/lib/errors";
import type { Actor } from "./common";

export type KdsTicket = {
  id: string;
  number: number;
  kind: "new" | "cancel";
  status: string;
  stationCode: string;
  createdAt: string;
  startedAt: string | null;
  readyAt: string | null;
  orderType: string;
  orderNo: number;
  source: string;
  table: string | null;
  notes: string;
  items: { id: string; name: string; variant: string; qty: number; notes: string; addons: string[]; status: string }[];
};

/** Live tickets for the kitchen display (one station or all), plus recently bumped ones for recall. */
export async function kdsTickets(db: DB, outletId: string, station: string | null, since: Date): Promise<{ live: KdsTicket[]; done: KdsTicket[] }> {
  const where = and(eq(kots.outletId, outletId), station ? eq(kots.stationCode, station) : undefined, gte(kots.createdAt, since));
  const rows = await db
    .select({ k: kots, type: orders.type, no: orders.number, source: orders.source, notes: orders.notes, table: tables.name })
    .from(kots)
    .innerJoin(orders, eq(orders.id, kots.orderId))
    .leftJoin(tables, eq(tables.id, orders.tableId))
    .where(and(where, inArray(kots.status, ["new", "preparing", "ready"])))
    .orderBy(asc(kots.createdAt))
    .limit(200);
  const ids = rows.map((r) => r.k.id);
  const items = ids.length
    ? await db
        .select()
        .from(orderItems)
        .where(or(inArray(orderItems.kotId, ids), inArray(orderItems.cancelKotId, ids)))
    : [];
  const toTicket = (r: (typeof rows)[number]): KdsTicket => ({
    id: r.k.id,
    number: r.k.number,
    kind: r.k.kind,
    status: r.k.status,
    stationCode: r.k.stationCode,
    createdAt: r.k.createdAt.toISOString(),
    startedAt: r.k.startedAt?.toISOString() ?? null,
    readyAt: r.k.readyAt?.toISOString() ?? null,
    orderType: r.type,
    orderNo: r.no,
    source: r.source,
    table: r.table,
    notes: r.notes,
    items: items
      .filter((i) => (r.k.kind === "cancel" ? i.cancelKotId === r.k.id : i.kotId === r.k.id))
      .map((i) => ({ id: i.id, name: i.name, variant: i.variantName, qty: i.qty, notes: i.notes, addons: i.addons.map((x) => x.name), status: i.status })),
  });
  const all = rows.map(toTicket);
  return { live: all.filter((t) => t.status !== "ready"), done: all.filter((t) => t.status === "ready").sort((a, b) => (b.readyAt ?? "").localeCompare(a.readyAt ?? "")).slice(0, 12) };
}

/** Kitchen bumps a ticket: new → preparing → ready. Cancel tickets are acknowledged straight to served. */
export async function bumpKot(db: DB, a: { kotId: string; outletId: string }, _actor: Actor) {
  const [k] = await db.select().from(kots).where(and(eq(kots.id, a.kotId), eq(kots.outletId, a.outletId))).limit(1);
  if (!k) throw new UserError("Ticket not found.");
  const now = new Date();
  if (k.kind === "cancel") {
    await db.update(kots).set({ status: "served", readyAt: now }).where(eq(kots.id, k.id));
    return "acknowledged";
  }
  if (k.status === "new") {
    await db.update(kots).set({ status: "preparing", startedAt: now }).where(and(eq(kots.id, k.id), eq(kots.status, "new")));
    return "preparing";
  }
  if (k.status === "preparing") {
    await db.update(kots).set({ status: "ready", readyAt: now, startedAt: k.startedAt ?? now }).where(and(eq(kots.id, k.id), eq(kots.status, "preparing")));
    await db.update(orderItems).set({ status: "ready" }).where(and(eq(orderItems.kotId, k.id), eq(orderItems.status, "sent")));
    return "ready";
  }
  throw new UserError("Ticket already done.");
}

/** Brings a ready ticket back to the screen (bumped by mistake). */
export async function recallKot(db: DB, a: { kotId: string; outletId: string }) {
  const [k] = await db.update(kots).set({ status: "preparing", readyAt: null }).where(and(eq(kots.id, a.kotId), eq(kots.outletId, a.outletId), eq(kots.status, "ready"))).returning();
  if (!k) throw new UserError("Only ready tickets can be recalled.");
  await db.update(orderItems).set({ status: "sent" }).where(and(eq(orderItems.kotId, k.id), eq(orderItems.status, "ready")));
}

/** Average minutes from KOT to ready per station over recent tickets (for the KDS header and reports). */
export async function avgTicketMinutes(db: DB, outletId: string, since: Date) {
  return db
    .select({ station: kots.stationCode, avg: sql<number>`coalesce(avg(extract(epoch from (${kots.readyAt} - ${kots.createdAt})) / 60), 0)::float`, n: sql<number>`count(*)::int` })
    .from(kots)
    .where(and(eq(kots.outletId, outletId), eq(kots.kind, "new"), gte(kots.createdAt, since), sql`${kots.readyAt} is not null`))
    .groupBy(kots.stationCode)
    .orderBy(desc(sql`count(*)`));
}
