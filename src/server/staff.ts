import bcrypt from "bcryptjs";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db";
import { attendance, roster, ROLES, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { UserError } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { getSetting } from "@/lib/settings";
import { hhmmToMin, istDate, istTime } from "@/lib/time";
import { isUniqueViolation, type Actor } from "./common";

export const StaffInput = z.object({
  name: z.string().trim().min(2, "Enter a name").max(60),
  email: z.string().trim().toLowerCase().max(120).refine((v) => !v || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Enter a valid email").default(""),
  phone: z.string().trim().default("").transform((v, ctx) => {
    if (!v) return "";
    const p = normalizePhone(v);
    if (!p) ctx.addIssue({ code: "custom", message: "Enter a 10-digit mobile number" });
    return p ?? "";
  }),
  role: z.enum(ROLES),
  outletId: z.uuid().nullish().or(z.literal("").transform(() => null)),
  password: z.string().max(100).default(""),
});

export async function createStaff(db: DB, input: z.input<typeof StaffInput>, actor: Actor & { role: string }) {
  const s = StaffInput.parse(input);
  if (!s.email && !s.phone) throw new UserError("Give an email or a mobile number to sign in with.");
  if (s.password.length < 8) throw new UserError("Password must be at least 8 characters.");
  if (s.role === "owner" && actor.role !== "owner") throw new UserError("Only an owner can create another owner.");
  try {
    const [u] = await db.insert(users).values({ name: s.name, email: s.email || null, phone: s.phone || null, role: s.role, outletId: s.outletId ?? null, passwordHash: await bcrypt.hash(s.password, 10) }).returning();
    await audit(db, { userId: actor.userId, userName: actor.userName, action: "staff.create", entity: "user", entityId: u.id, details: { role: s.role } });
    return u;
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("Another staff member already uses that email or mobile number.");
    throw e;
  }
}

export async function updateStaff(db: DB, id: string, input: z.input<typeof StaffInput> & { active: boolean }, actor: Actor & { role: string }) {
  const s = StaffInput.parse(input);
  const [cur] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!cur) throw new UserError("Staff member not found.");
  if ((cur.role === "owner" || s.role === "owner") && actor.role !== "owner") throw new UserError("Only an owner can change an owner account.");
  if (cur.id === actor.userId && (!input.active || s.role !== cur.role)) throw new UserError("You cannot deactivate yourself or change your own role.");
  try {
    await db
      .update(users)
      .set({ name: s.name, email: s.email || null, phone: s.phone || null, role: s.role, outletId: s.outletId ?? null, active: input.active, sessionVersion: input.active && s.role === cur.role ? cur.sessionVersion : cur.sessionVersion + 1 })
      .where(eq(users.id, id));
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("Another staff member already uses that email or mobile number.");
    throw e;
  }
  await audit(db, { userId: actor.userId, userName: actor.userName, action: "staff.update", entity: "user", entityId: id, details: { role: s.role, active: input.active } });
}

export async function resetStaffPassword(db: DB, id: string, password: string, actor: Actor & { role: string }) {
  if (password.length < 8) throw new UserError("Password must be at least 8 characters.");
  const [cur] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!cur) throw new UserError("Staff member not found.");
  if (cur.role === "owner" && actor.role !== "owner") throw new UserError("Only an owner can reset an owner's password.");
  await db.update(users).set({ passwordHash: await bcrypt.hash(password, 10), sessionVersion: cur.sessionVersion + 1, failedLogins: 0, lockedUntil: null }).where(eq(users.id, id));
  await audit(db, { userId: actor.userId, userName: actor.userName, action: "staff.reset_password", entity: "user", entityId: id });
}

/** Minutes late versus the rostered shift start (after the grace period); 0 when not rostered. */
export function lateMinutes(clockIn: Date, shiftStart: string | null, graceMin: number): number {
  if (!shiftStart) return 0;
  const mins = hhmmToMin(istTime(clockIn)) - hhmmToMin(shiftStart);
  return mins > graceMin ? mins : 0;
}

/** One attendance row per person per IST day (unique index makes double taps harmless). */
export async function clockIn(db: DB, a: { userId: string; outletId: string | null; now?: Date }) {
  const now = a.now ?? new Date();
  const date = istDate(now);
  const [r, ops, shifts] = await Promise.all([db.select().from(roster).where(and(eq(roster.userId, a.userId), eq(roster.date, date))).limit(1), getSetting(db, "ops"), getSetting(db, "shifts")]);
  const shift = shifts.find((s) => s.id === r[0]?.shiftId);
  const [row] = await db
    .insert(attendance)
    .values({ userId: a.userId, outletId: a.outletId, date, clockIn: now, lateMin: lateMinutes(now, shift?.start ?? null, ops.lateGraceMin) })
    .onConflictDoNothing({ target: [attendance.userId, attendance.date] })
    .returning();
  if (!row) throw new UserError("You have already clocked in today.");
  return row;
}

export async function clockOut(db: DB, a: { userId: string; now?: Date }) {
  const now = a.now ?? new Date();
  const [row] = await db
    .update(attendance)
    .set({ clockOut: now })
    .where(and(eq(attendance.userId, a.userId), sql`${attendance.clockOut} is null`, sql`${attendance.date} >= ${istDate(new Date(now.getTime() - 20 * 3_600_000))}`))
    .returning();
  if (!row) throw new UserError("You are not clocked in.");
  return row;
}

export async function setRoster(db: DB, a: { userId: string; date: string; shiftId: string | null }, actor: Actor) {
  if (!a.shiftId) await db.delete(roster).where(and(eq(roster.userId, a.userId), eq(roster.date, a.date)));
  else await db.insert(roster).values({ userId: a.userId, date: a.date, shiftId: a.shiftId }).onConflictDoUpdate({ target: [roster.userId, roster.date], set: { shiftId: a.shiftId } });
  await audit(db, { userId: actor.userId, userName: actor.userName, action: "staff.roster", entity: "user", entityId: a.userId, details: { date: a.date, shift: a.shiftId } });
}
