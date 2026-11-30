import { and, eq, inArray, sql } from "drizzle-orm";
import type { DB, Executor } from "@/db";
import { bills, cashMoves, dayCloses, kots, orderItems, orders, payments } from "@/db/schema";
import { audit } from "@/lib/audit";
import { UserError } from "@/lib/errors";
import type { Actor } from "./common";

export type DaySummary = {
  date: string;
  bills: number;
  voidBills: number;
  gross: number;
  discounts: number;
  serviceCharge: number;
  tax: number;
  roundOff: number;
  net: number;
  byMode: Record<string, number>;
  refunds: Record<string, number>;
  byType: Record<string, number>;
  covers: number;
  float: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
  openOrders: number;
  cancelledAfterKot: { count: number; value: number };
  complimentary: { count: number; value: number };
  kotsWithoutBill: number;
  reprints: number;
};

/** Z-report figures for one outlet and business date (money in paise). */
export async function daySummary(db: Executor, outletId: string, date: string, defaultFloat = 0): Promise<DaySummary> {
  const [billRows, payRows, moveRows, typeRows, openRows, cancelRow, ncRow, orphanRow, coverRow] = await Promise.all([
    db
      .select({
        status: bills.status,
        n: sql<number>`count(*)::int`,
        gross: sql<number>`coalesce(sum(${bills.subtotal}),0)::bigint`,
        disc: sql<number>`coalesce(sum(${bills.discount} + ${bills.loyaltyValue}),0)::bigint`,
        sc: sql<number>`coalesce(sum(${bills.serviceCharge}),0)::bigint`,
        tax: sql<number>`coalesce(sum(${bills.taxTotal} + ${bills.serviceTax}),0)::bigint`,
        ro: sql<number>`coalesce(sum(${bills.roundOff}),0)::bigint`,
        total: sql<number>`coalesce(sum(${bills.total}),0)::bigint`,
        reprints: sql<number>`coalesce(sum(greatest(${bills.printedCount} - 1, 0)),0)::int`,
      })
      .from(bills)
      .where(and(eq(bills.outletId, outletId), eq(bills.businessDate, date)))
      .groupBy(bills.status),
    db
      .select({ mode: payments.mode, kind: payments.kind, amt: sql<number>`coalesce(sum(${payments.amount}),0)::bigint` })
      .from(payments)
      .where(and(eq(payments.outletId, outletId), eq(payments.businessDate, date)))
      .groupBy(payments.mode, payments.kind),
    db
      .select({ kind: cashMoves.kind, amt: sql<number>`coalesce(sum(${cashMoves.amount}),0)::bigint` })
      .from(cashMoves)
      .where(and(eq(cashMoves.outletId, outletId), eq(cashMoves.businessDate, date)))
      .groupBy(cashMoves.kind),
    db
      .select({ type: orders.type, total: sql<number>`coalesce(sum(${bills.total}),0)::bigint` })
      .from(bills)
      .innerJoin(orders, eq(orders.id, bills.orderId))
      .where(and(eq(bills.outletId, outletId), eq(bills.businessDate, date), eq(bills.status, "settled")))
      .groupBy(orders.type),
    db.select({ n: sql<number>`count(*)::int` }).from(orders).where(and(eq(orders.outletId, outletId), eq(orders.businessDate, date), inArray(orders.status, ["open", "billed"]))),
    db
      .select({ n: sql<number>`count(*)::int`, v: sql<number>`coalesce(sum((${orderItems.unitPrice} + ${orderItems.addonTotal}) * ${orderItems.qty}),0)::bigint` })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(and(eq(orders.outletId, outletId), eq(orders.businessDate, date), eq(orderItems.cancelledAfterKot, true))),
    db
      .select({ n: sql<number>`count(*)::int`, v: sql<number>`coalesce(sum((${orderItems.unitPrice} + ${orderItems.addonTotal}) * ${orderItems.qty}),0)::bigint` })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(and(eq(orders.outletId, outletId), eq(orders.businessDate, date), eq(orderItems.complimentary, true), sql`${orderItems.status} <> 'cancelled'`)),
    db
      .select({ n: sql<number>`count(distinct ${kots.orderId})::int` })
      .from(kots)
      .innerJoin(orders, eq(orders.id, kots.orderId))
      .where(and(eq(kots.outletId, outletId), eq(kots.businessDate, date), eq(kots.kind, "new"), eq(orders.status, "cancelled"))),
    db
      .select({ n: sql<number>`coalesce(sum(${orders.guests}),0)::int` })
      .from(orders)
      .where(and(eq(orders.outletId, outletId), eq(orders.businessDate, date), eq(orders.type, "dine_in"), eq(orders.status, "settled"))),
  ]);
  const settled = billRows.find((r) => r.status === "settled");
  const voided = billRows.find((r) => r.status === "void");
  const byMode: Record<string, number> = {};
  const refunds: Record<string, number> = {};
  for (const p of payRows) (p.kind === "payment" ? byMode : refunds)[p.mode] = Number(p.amt);
  const mv = (k: string) => Number(moveRows.find((m) => m.kind === k)?.amt ?? 0);
  const float = moveRows.some((m) => m.kind === "float") ? mv("float") : defaultFloat;
  const byType: Record<string, number> = {};
  for (const t of typeRows) byType[t.type] = Number(t.total);
  const covers = coverRow[0]?.n ?? 0;
  const cash = (byMode.cash ?? 0) - (refunds.cash ?? 0);
  return {
    date,
    bills: settled?.n ?? 0,
    voidBills: voided?.n ?? 0,
    gross: Number(settled?.gross ?? 0),
    discounts: Number(settled?.disc ?? 0),
    serviceCharge: Number(settled?.sc ?? 0),
    tax: Number(settled?.tax ?? 0),
    roundOff: Number(settled?.ro ?? 0),
    net: Number(settled?.total ?? 0),
    byMode,
    refunds,
    byType,
    covers,
    float,
    cashIn: mv("in"),
    cashOut: mv("out"),
    expectedCash: float + cash + mv("in") - mv("out"),
    openOrders: openRows[0]?.n ?? 0,
    cancelledAfterKot: { count: cancelRow[0]?.n ?? 0, value: Number(cancelRow[0]?.v ?? 0) },
    complimentary: { count: ncRow[0]?.n ?? 0, value: Number(ncRow[0]?.v ?? 0) },
    kotsWithoutBill: orphanRow[0]?.n ?? 0,
    reprints: billRows.reduce((s, r) => s + r.reprints, 0),
  };
}

export async function addCashMove(db: DB, a: { outletId: string; date: string; kind: "float" | "in" | "out"; amount: number; reason: string }, actor: Actor) {
  if (a.amount <= 0) throw new UserError("Enter an amount.");
  if (a.kind !== "float" && a.reason.trim().length < 2) throw new UserError("Give a reason (e.g. vegetables bought from market).");
  const closed = await db.select({ id: dayCloses.id }).from(dayCloses).where(and(eq(dayCloses.outletId, a.outletId), eq(dayCloses.businessDate, a.date), sql`${dayCloses.reopenedAt} is null`)).limit(1);
  if (closed.length) throw new UserError("This day is already closed.");
  if (a.kind === "float") await db.delete(cashMoves).where(and(eq(cashMoves.outletId, a.outletId), eq(cashMoves.businessDate, a.date), eq(cashMoves.kind, "float")));
  await db.insert(cashMoves).values({ outletId: a.outletId, businessDate: a.date, kind: a.kind, amount: a.amount, reason: a.reason.trim(), by: actor.userId });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: a.outletId, action: `cash.${a.kind}`, details: { amount: a.amount, reason: a.reason } });
}

/** Closes the business day: records counted cash vs expected; blocked while orders are still running unless forced with a note. */
export async function closeDay(db: DB, a: { outletId: string; date: string; countedCash: number; note: string; force: boolean; defaultFloat: number }, actor: Actor) {
  const s = await daySummary(db, a.outletId, a.date, a.defaultFloat);
  if (s.openOrders > 0 && !a.force) throw new UserError(`${s.openOrders} order(s) are still open or unpaid. Settle or cancel them first.`);
  if (s.openOrders > 0 && a.note.trim().length < 3) throw new UserError("Add a note explaining the open orders.");
  const variance = a.countedCash - s.expectedCash;
  if (Math.abs(variance) >= 10000 && a.note.trim().length < 3) throw new UserError("Cash differs by ₹100 or more. Add a note.");
  const values = { totals: s, expectedCash: s.expectedCash, countedCash: a.countedCash, variance, note: a.note.trim(), closedBy: actor.userId, closedAt: new Date(), reopenedAt: null };
  const [row] = await db
    .insert(dayCloses)
    .values({ outletId: a.outletId, businessDate: a.date, ...values })
    .onConflictDoUpdate({ target: [dayCloses.outletId, dayCloses.businessDate], set: values, setWhere: sql`${dayCloses.reopenedAt} is not null` })
    .returning();
  if (!row) throw new UserError("This day is already closed.");
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: a.outletId, action: "day.close", entity: "day_close", entityId: row.id, details: { date: a.date, net: s.net, expected_cash: s.expectedCash, counted: a.countedCash, variance } });
  return row;
}

export async function reopenDay(db: DB, a: { outletId: string; date: string }, actor: Actor) {
  const [row] = await db.update(dayCloses).set({ reopenedAt: new Date() }).where(and(eq(dayCloses.outletId, a.outletId), eq(dayCloses.businessDate, a.date), sql`${dayCloses.reopenedAt} is null`)).returning();
  if (!row) throw new UserError("This day is not closed.");
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: a.outletId, action: "day.reopen", entity: "day_close", entityId: row.id, details: { date: a.date } });
}
