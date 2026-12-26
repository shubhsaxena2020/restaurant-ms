"use server";

import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { refreshDemoIfStale } from "@/db/demo-reset";
import { userSessions, users } from "@/db/schema";
import { toActionError, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { clearSessionCookie, clientIp, createSessionCookie, getUser, invalidateSessionCache, requirePerm } from "@/lib/auth";
import { invalidateCatalog } from "@/server/views";
import { OUTLET_COOKIE } from "@/lib/outlet";
import { homeFor } from "@/lib/permissions";
import { normalizePhone } from "@/lib/phone";
import { hit, isLimited, rateLimit, resetRateLimit } from "@/lib/rate-limit";

const LoginSchema = z.object({ id: z.string().trim().min(3, "Enter your email or mobile number").max(120), password: z.string().min(1, "Enter your password").max(200), next: z.string().max(200).optional() });

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
// Constant-time-ish path for unknown accounts (bcrypt of a dummy hash).
const DUMMY = "$2b$10$65QztqcmuACUWXliuoa7yeSHfNAZklU6yLtBtjcfEFH25aHHqpPDm";

export async function loginAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let dest = "/dashboard";
  try {
    const input = LoginSchema.parse(Object.fromEntries(fd));
    const ip = await clientIp();
    // Staff share the restaurant's Wi-Fi (one IP): only failures are counted per account+IP.
    const failKey = `login-fail:${ip}:${input.id.toLowerCase()}`;
    if (!rateLimit(`login:${ip}`, 300, 10 * 60_000).ok || isLimited(failKey, 10).limited) throw new UserError("Too many attempts. Please wait a few minutes and try again.");
    const db = await getDb();
    const phone = normalizePhone(input.id);
    const where = phone && !input.id.includes("@") ? eq(users.phone, phone) : sql`lower(${users.email}) = ${input.id.toLowerCase()}`;
    const [u] = await db.select().from(users).where(where).limit(1);
    const ok = await bcrypt.compare(input.password, u?.passwordHash ?? DUMMY);
    if (!u || !u.active) {
      hit(failKey, 10 * 60_000);
      await audit(db, { action: "auth.login_failed", details: { reason: u ? "inactive" : "unknown" }, ip });
      throw new UserError("Wrong email/mobile or password.");
    }
    if (u.lockedUntil && u.lockedUntil > new Date()) throw new UserError(`Account locked after too many wrong passwords. Try again after ${LOCK_MINUTES} minutes or ask the owner to reset it.`);
    if (!ok) {
      hit(failKey, 10 * 60_000);
      const fails = u.failedLogins + 1;
      await db.update(users).set({ failedLogins: fails, lockedUntil: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null }).where(eq(users.id, u.id));
      await audit(db, { userId: u.id, userName: u.name, action: "auth.login_failed", details: { fails }, ip });
      throw new UserError(fails >= MAX_FAILS ? `Too many wrong passwords. Account locked for ${LOCK_MINUTES} minutes.` : "Wrong email/mobile or password.");
    }
    resetRateLimit(failKey);
    // Hosted demo only (off by default): rebuild stale demo data before the first screen is shown.
    if (await refreshDemoIfStale(db)) invalidateCatalog();
    const h = await headers();
    await createSessionCookie({ id: u.id, role: u.role, sessionVersion: u.sessionVersion }, { ip, userAgent: h.get("user-agent") ?? "" });
    await Promise.all([
      db.update(users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, u.id)),
      audit(db, { userId: u.id, userName: u.name, outletId: u.outletId, action: "auth.login", details: { role: u.role }, ip }),
    ]);
    const next = input.next && input.next.startsWith("/") && !input.next.startsWith("//") && !input.next.startsWith("/login") ? input.next : null;
    dest = next ?? homeFor(u.role);
  } catch (e) {
    return toActionError(e);
  }
  redirect(dest);
}

export async function logoutAction() {
  const u = await getUser();
  if (u) {
    const db = await getDb();
    await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.id, u.sessionId));
    invalidateSessionCache({ sid: u.sessionId });
    await audit(db, { userId: u.id, userName: u.name, action: "auth.logout" });
  }
  await clearSessionCookie();
  redirect("/login");
}

export async function switchOutletAction(fd: FormData) {
  await requirePerm("outlets.all");
  const v = String(fd.get("outlet") ?? "all");
  const jar = await cookies();
  jar.set(OUTLET_COOKIE, /^[0-9a-f-]{36}$/.test(v) ? v : "all", { path: "/", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production", maxAge: 365 * 86400 });
  const ref = (await headers()).get("referer");
  let path = "/dashboard";
  try {
    if (ref) path = new URL(ref).pathname;
  } catch {}
  redirect(path);
}

const PwSchema = z
  .object({ current: z.string().min(1, "Enter your current password"), password: z.string().min(8, "At least 8 characters").max(100), confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });

export async function changePasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const u = await getUser();
    if (!u) throw new UserError("Please sign in again.");
    const input = PwSchema.parse(Object.fromEntries(fd));
    const db = await getDb();
    const [row] = await db.select().from(users).where(eq(users.id, u.id)).limit(1);
    if (!row || !(await bcrypt.compare(input.current, row.passwordHash))) throw new UserError("Current password is wrong.");
    await db.update(users).set({ passwordHash: await bcrypt.hash(input.password, 10), sessionVersion: row.sessionVersion + 1 }).where(eq(users.id, u.id));
    invalidateSessionCache({ userId: u.id });
    await createSessionCookie({ id: u.id, role: u.role, sessionVersion: row.sessionVersion + 1 });
    await audit(db, { userId: u.id, userName: u.name, action: "auth.password_changed" });
    return { ok: true, message: "Password changed. Other devices were signed out." };
  } catch (e) {
    return toActionError(e);
  }
}
