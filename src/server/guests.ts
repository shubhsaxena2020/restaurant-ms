import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db";
import { customers, reservations, waitlist } from "@/db/schema";
import { audit } from "@/lib/audit";
import { UserError } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import type { Actor } from "./common";
import { openOrder } from "./orders";

export const CustomerInput = z.object({
  phone: z.string().trim().transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) ctx.addIssue({ code: "custom", message: "Enter a 10-digit mobile number" });
    return p ?? "";
  }),
  name: z.string().trim().max(60).default(""),
  email: z.string().trim().max(120).default(""),
  birthday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().or(z.literal("").transform(() => null)),
  anniversary: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().or(z.literal("").transform(() => null)),
  tags: z.string().trim().max(120).default(""),
  notes: z.string().trim().max(400).default(""),
  marketingOk: z.boolean().default(false),
});

/** Finds a guest by phone or creates one; fills empty fields without overwriting existing ones. */
export async function upsertCustomer(db: Executor, input: z.input<typeof CustomerInput>) {
  const c = CustomerInput.parse(input);
  const [row] = await db
    .insert(customers)
    .values({ phone: c.phone, name: c.name, email: c.email, birthday: c.birthday ?? null, anniversary: c.anniversary ?? null, tags: c.tags, notes: c.notes, marketingOk: c.marketingOk })
    .onConflictDoUpdate({
      target: customers.phone,
      set: {
        name: sql`case when ${customers.name} = '' then excluded.name else ${customers.name} end`,
        email: sql`case when ${customers.email} = '' then excluded.email else ${customers.email} end`,
      },
    })
    .returning();
  return row;
}

export async function updateCustomer(db: DB, id: string, input: z.input<typeof CustomerInput>, actor: Actor) {
  const c = CustomerInput.parse(input);
  const [row] = await db.update(customers).set({ phone: c.phone, name: c.name, email: c.email, birthday: c.birthday ?? null, anniversary: c.anniversary ?? null, tags: c.tags, notes: c.notes, marketingOk: c.marketingOk }).where(eq(customers.id, id)).returning();
  if (!row) throw new UserError("Guest not found.");
  await audit(db, { userId: actor.userId, userName: actor.userName, action: "customer.update", entity: "customer", entityId: id });
  return row;
}

export const ReservationInput = z.object({
  outletId: z.uuid(),
  name: z.string().trim().min(2, "Enter the guest's name").max(60),
  phone: z.string().trim().transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) ctx.addIssue({ code: "custom", message: "Enter a 10-digit mobile number" });
    return p ?? "";
  }),
  partySize: z.coerce.number().int().min(1).max(60),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time"),
  tableId: z.uuid().nullish().or(z.literal("").transform(() => null)),
  notes: z.string().trim().max(200).default(""),
  source: z.string().max(20).default("phone"),
});

export async function createReservation(db: DB, input: z.input<typeof ReservationInput>, actor: Actor) {
  const r = ReservationInput.parse(input);
  const at = new Date(`${r.date}T${r.time}:00+05:30`);
  if (at.getTime() < Date.now() - 30 * 60_000) throw new UserError("That time is in the past.");
  if (r.tableId) {
    // Same table within ±90 minutes is a clash.
    const clash = await db
      .select({ id: reservations.id })
      .from(reservations)
      .where(and(eq(reservations.tableId, r.tableId), eq(reservations.status, "booked"), sql`abs(extract(epoch from (${reservations.at} - ${at.toISOString()}::timestamptz))) < 5400`))
      .limit(1);
    if (clash.length) throw new UserError("That table already has a booking within 90 minutes of this time.");
  }
  const c = await upsertCustomer(db, { phone: r.phone, name: r.name });
  const [row] = await db.insert(reservations).values({ outletId: r.outletId, customerId: c.id, name: r.name, phone: r.phone, partySize: r.partySize, at, tableId: r.tableId ?? null, notes: r.notes, source: r.source, createdBy: actor.userId }).returning();
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: r.outletId, action: "reservation.create", entity: "reservation", entityId: row.id, details: { party: r.partySize } });
  return row;
}

export async function setReservationStatus(db: DB, a: { id: string; status: "no_show" | "cancelled" }, actor: Actor) {
  const [r] = await db.update(reservations).set({ status: a.status }).where(and(eq(reservations.id, a.id), eq(reservations.status, "booked"))).returning();
  if (!r) throw new UserError("Only upcoming bookings can be changed.");
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: r.outletId, action: `reservation.${a.status}`, entity: "reservation", entityId: r.id });
}

/** Seats a booking: opens the table's order (fails cleanly if the table is busy). */
export async function seatReservation(db: DB, a: { id: string; tableId: string }, actor: Actor) {
  const [r] = await db.select().from(reservations).where(eq(reservations.id, a.id)).limit(1);
  if (!r || r.status !== "booked") throw new UserError("Only upcoming bookings can be seated.");
  const order = await openOrder(db, { outletId: r.outletId, type: "dine_in", source: "pos", tableId: a.tableId, guests: r.partySize, customerId: r.customerId, customerName: r.name, customerPhone: r.phone, captainId: actor.userId }, actor);
  await db.update(reservations).set({ status: "seated", tableId: a.tableId }).where(eq(reservations.id, r.id));
  return order;
}

export async function addToWaitlist(db: DB, a: { outletId: string; name: string; phone: string; partySize: number; quotedMin: number }, actor: Actor) {
  const phone = normalizePhone(a.phone);
  if (!phone) throw new UserError("Enter a 10-digit mobile number.");
  if (a.name.trim().length < 2) throw new UserError("Enter the guest's name.");
  if (!(a.partySize >= 1 && a.partySize <= 60)) throw new UserError("Party size 1-60.");
  const [w] = await db.insert(waitlist).values({ outletId: a.outletId, name: a.name.trim(), phone, partySize: a.partySize, quotedMin: Math.max(0, Math.min(180, a.quotedMin)) }).returning();
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: a.outletId, action: "waitlist.add", entity: "waitlist", entityId: w.id, details: { party: a.partySize } });
  return w;
}

export async function setWaitlistStatus(db: DB, a: { id: string; status: "notified" | "left" }) {
  const [w] = await db.update(waitlist).set({ status: a.status }).where(and(eq(waitlist.id, a.id), inArray(waitlist.status, ["waiting", "notified"]))).returning();
  if (!w) throw new UserError("This party is no longer waiting.");
}

export async function seatWaitlist(db: DB, a: { id: string; tableId: string }, actor: Actor) {
  const [w] = await db.select().from(waitlist).where(eq(waitlist.id, a.id)).limit(1);
  if (!w || !["waiting", "notified"].includes(w.status)) throw new UserError("This party is no longer waiting.");
  const c = await upsertCustomer(db, { phone: w.phone, name: w.name });
  const order = await openOrder(db, { outletId: w.outletId, type: "dine_in", source: "pos", tableId: a.tableId, guests: w.partySize, customerId: c.id, customerName: w.name, customerPhone: w.phone, captainId: actor.userId }, actor);
  await db.update(waitlist).set({ status: "seated", seatedAt: new Date(), tableId: a.tableId }).where(eq(waitlist.id, w.id));
  return order;
}

/**
 * Quoted wait for a new party: based on how long occupied tables of a suitable size have been
 * seated versus the outlet's typical dine-in duration (default 50 minutes) and the queue ahead.
 */
export function estimateWait(a: { partySize: number; occupied: { seats: number; seatedMin: number }[]; queueAhead: number; typicalMin?: number }): number {
  const typical = a.typicalMin ?? 50;
  const fitting = a.occupied.filter((t) => t.seats >= a.partySize).map((t) => Math.max(5, typical - t.seatedMin)).sort((x, y) => x - y);
  if (!fitting.length) return 15 + a.queueAhead * 10;
  const idx = Math.min(fitting.length - 1, a.queueAhead);
  return Math.round(Math.max(5, fitting[idx]) / 5) * 5;
}
