"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { formObject, run, UserError, type ActionState } from "@/lib/action";
import { AuthzError, requirePerm, type SessionUser } from "@/lib/auth";
import { eq } from "drizzle-orm";
import { reservations, tables, waitlist } from "@/db/schema";
import { opOutlet } from "@/lib/outlet";
import { parseRupees } from "@/lib/money";
import { getSetting } from "@/lib/settings";
import { addCashMove, closeDay, reopenDay } from "@/server/dayclose";
import { addToWaitlist, createReservation, seatReservation, seatWaitlist, setReservationStatus, setWaitlistStatus, updateCustomer, upsertCustomer } from "@/server/guests";
import { recordPurchase, recordWastage, stockCount, transferStock } from "@/server/inventory";
import { clockIn, clockOut, createStaff, resetStaffPassword, setRoster, updateStaff } from "@/server/staff";
import { bizDate } from "@/server/common";

const actor = (u: SessionUser) => ({ userId: u.id, userName: u.name });
const Uuid = z.uuid();

/** Staff pinned to an outlet may only touch that outlet's bookings, waitlist and tables. */
async function assertGuestOutlet(u: SessionUser, kind: "reservation" | "waitlist" | "table", id: string) {
  const db = await getDb();
  const t = kind === "reservation" ? reservations : kind === "waitlist" ? waitlist : tables;
  const [row] = await db.select({ outletId: t.outletId }).from(t).where(eq(t.id, id)).limit(1);
  if (!row) throw new UserError("Not found.");
  if (u.role !== "owner" && u.outletId && u.outletId !== row.outletId) throw new AuthzError("This belongs to another outlet.");
}

// ---------------- Day close ----------------

export async function cashMoveAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("dayclose.close");
    const db = await getDb();
    const f = formObject(fd);
    const amount = parseRupees(f.amount);
    if (amount == null) throw new UserError("Enter an amount in rupees.");
    await addCashMove(db, { outletId: await opOutlet(db, u), date: await bizDate(db), kind: z.enum(["float", "in", "out"]).parse(f.kind), amount, reason: f.reason ?? "" }, actor(u));
    revalidatePath("/day-close");
    return { ok: true, message: "Recorded" };
  });
}

export async function closeDayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("dayclose.close");
    const db = await getDb();
    const f = formObject(fd);
    const counted = parseRupees(f.counted);
    if (counted == null) throw new UserError("Enter the cash counted in the drawer.");
    const ops = await getSetting(db, "ops");
    const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(f.date);
    if (date > (await bizDate(db))) throw new UserError("You cannot close a future business day.");
    const row = await closeDay(db, { outletId: await opOutlet(db, u), date, countedCash: counted, note: f.note ?? "", force: f.force === "on", defaultFloat: ops.defaultFloat }, actor(u));
    revalidatePath("/day-close");
    return { ok: true, message: `Day closed. Variance ₹${(row.variance / 100).toFixed(2)}` };
  });
}

export async function reopenDayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("dayclose.reopen");
    const db = await getDb();
    await reopenDay(db, { outletId: await opOutlet(db, u), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(String(fd.get("date"))) }, actor(u));
    revalidatePath("/day-close");
    return { ok: true, message: "Day reopened" };
  });
}

// ---------------- Inventory ----------------

export async function purchaseAction(input: { supplierId: string | null; invoiceNo: string; date: string; tax: number; note: string; lines: { ingredientId: string; qty: number; unitCost: number }[] }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("inventory.manage");
    const db = await getDb();
    const p = await recordPurchase(db, { ...input, supplierId: input.supplierId || null, outletId: await opOutlet(db, u) }, actor(u));
    revalidatePath("/inventory");
    return { ok: true, message: `Purchase saved (₹${(p.total / 100).toFixed(2)})` };
  });
}

export async function wastageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("inventory.wastage");
    const db = await getDb();
    const f = formObject(fd);
    await recordWastage(db, { outletId: await opOutlet(db, u), ingredientId: Uuid.parse(f.ingredientId), qty: Number(f.qty), reason: f.reason ?? "" }, actor(u));
    revalidatePath("/inventory");
    return { ok: true, message: "Wastage recorded" };
  });
}

export async function countAction(input: { counts: { ingredientId: string; counted: number }[] }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("inventory.manage");
    const db = await getDb();
    const counts = z.array(z.object({ ingredientId: z.uuid(), counted: z.number().min(0).max(1_000_000) })).min(1).max(200).parse(input.counts);
    const r = await stockCount(db, { outletId: await opOutlet(db, u), counts }, actor(u));
    revalidatePath("/inventory");
    const value = r.reduce((s, x) => s + x.value, 0);
    return { ok: true, message: `Stock count saved. Variance value ₹${(value / 100).toFixed(2)}` };
  });
}

export async function transferAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("inventory.manage");
    const db = await getDb();
    const f = formObject(fd);
    await transferStock(db, { fromOutletId: await opOutlet(db, u), toOutletId: Uuid.parse(f.toOutletId), ingredientId: Uuid.parse(f.ingredientId), qty: Number(f.qty) }, actor(u));
    revalidatePath("/inventory");
    return { ok: true, message: "Transferred" };
  });
}

// ---------------- Guests ----------------

export async function reservationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("reservations.manage");
    const db = await getDb();
    await createReservation(db, { ...formObject(fd), outletId: await opOutlet(db, u) } as never, actor(u));
    revalidatePath("/reservations");
    return { ok: true, message: "Booking saved" };
  });
}

export async function reservationStatusAction(input: { id: string; status: "no_show" | "cancelled" }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("reservations.manage");
    await assertGuestOutlet(u, "reservation", Uuid.parse(input.id));
    await setReservationStatus(await getDb(), { id: Uuid.parse(input.id), status: input.status === "no_show" ? "no_show" : "cancelled" }, actor(u));
    revalidatePath("/reservations");
  });
}

export async function seatReservationAction(input: { id: string; tableId: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("reservations.manage");
    await assertGuestOutlet(u, "reservation", Uuid.parse(input.id));
    await assertGuestOutlet(u, "table", Uuid.parse(input.tableId));
    const o = await seatReservation(await getDb(), { id: Uuid.parse(input.id), tableId: Uuid.parse(input.tableId) }, actor(u));
    revalidatePath("/reservations");
    return { ok: true, message: "Seated. Table opened.", data: { orderId: o.id } };
  });
}

export async function waitlistAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("reservations.manage");
    const db = await getDb();
    const f = formObject(fd);
    await addToWaitlist(db, { outletId: await opOutlet(db, u), name: f.name ?? "", phone: f.phone ?? "", partySize: Number(f.partySize), quotedMin: Number(f.quotedMin) || 15 }, actor(u));
    revalidatePath("/reservations");
    return { ok: true, message: "Added to waitlist" };
  });
}

export async function waitlistStatusAction(input: { id: string; status: "notified" | "left" }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("reservations.manage");
    await assertGuestOutlet(u, "waitlist", Uuid.parse(input.id));
    await setWaitlistStatus(await getDb(), { id: Uuid.parse(input.id), status: input.status === "left" ? "left" : "notified" });
    revalidatePath("/reservations");
  });
}

export async function seatWaitlistAction(input: { id: string; tableId: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("reservations.manage");
    await assertGuestOutlet(u, "waitlist", Uuid.parse(input.id));
    await assertGuestOutlet(u, "table", Uuid.parse(input.tableId));
    await seatWaitlist(await getDb(), { id: Uuid.parse(input.id), tableId: Uuid.parse(input.tableId) }, actor(u));
    revalidatePath("/reservations");
    return { ok: true, message: "Seated. Table opened." };
  });
}

export async function customerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("customers.edit");
    const db = await getDb();
    const f = formObject(fd);
    const data = { ...f, marketingOk: f.marketingOk === "on" };
    if (f.id) await updateCustomer(db, Uuid.parse(f.id), data as never, actor(u));
    else await upsertCustomer(db, data as never);
    revalidatePath("/customers");
    return { ok: true, message: "Guest saved" };
  });
}

// ---------------- Staff ----------------

export async function staffAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("staff.manage");
    const db = await getDb();
    const f = formObject(fd);
    if (f.id) await updateStaff(db, Uuid.parse(f.id), { ...f, active: f.active === "on" } as never, { ...actor(u), role: u.role });
    else await createStaff(db, f as never, { ...actor(u), role: u.role });
    revalidatePath("/staff");
    return { ok: true, message: "Saved" };
  });
}

export async function resetPasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("staff.manage");
    await resetStaffPassword(await getDb(), Uuid.parse(String(fd.get("id"))), String(fd.get("password") ?? ""), { ...actor(u), role: u.role });
    return { ok: true, message: "Password reset. They are signed out everywhere." };
  });
}

export async function rosterAction(input: { userId: string; date: string; shiftId: string | null }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("staff.manage");
    await setRoster(await getDb(), { userId: Uuid.parse(input.userId), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(input.date), shiftId: input.shiftId || null }, actor(u));
    revalidatePath("/staff");
  });
}

export async function clockAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("clock.self");
    const db = await getDb();
    if (fd.get("kind") === "out") {
      await clockOut(db, { userId: u.id });
      revalidatePath("/clock");
      return { ok: true, message: "Clocked out. Thank you!" };
    }
    const r = await clockIn(db, { userId: u.id, outletId: u.outletId });
    revalidatePath("/clock");
    return { ok: true, message: r.lateMin ? `Clocked in (${r.lateMin} min late)` : "Clocked in. Have a good shift!" };
  });
}
