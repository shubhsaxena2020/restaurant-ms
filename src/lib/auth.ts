import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SignJWT, jwtVerify } from "jose";
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { userSessions, users } from "@/db/schema";
import { timed } from "./perf";
import { can, type Permission, type Role } from "./permissions";

export const SESSION_COOKIE = "rms_session";
const SESSION_HOURS = 14;
/** Kitchen display screens stay signed in for a week (they hang on the kitchen wall). */
const KITCHEN_SESSION_HOURS = 24 * 7;

export function authSecret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) {
    if (process.env.NODE_ENV === "production" && process.env.VERCEL) throw new Error("AUTH_SECRET must be set (>= 32 chars) in production");
    return new TextEncoder().encode("dev-only-insecure-secret-change-me-0123456789");
  }
  return new TextEncoder().encode(s);
}

export type SessionUser = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: Role;
  outletId: string | null;
  sessionId: string;
};

export async function createSessionCookie(u: { id: string; role: Role; sessionVersion: number }, meta: { ip?: string; userAgent?: string } = {}) {
  const db = await getDb();
  const [row] = await db
    .insert(userSessions)
    .values({ userId: u.id, ip: (meta.ip ?? "").slice(0, 64), userAgent: (meta.userAgent ?? "").slice(0, 200) })
    .returning({ id: userSessions.id });
  const maxAge = (u.role === "kitchen" ? KITCHEN_SESSION_HOURS : SESSION_HOURS) * 3600;
  const token = await new SignJWT({ role: u.role, v: u.sessionVersion, sid: row.id })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(u.id)
    .setIssuedAt()
    .setExpirationTime(`${maxAge}s`)
    .sign(authSecret());
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge });
  return row.id;
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

/**
 * Per-instance cache of validated sessions (sid → user) so most requests need no DB round trip
 * for auth. Other instances pick up revocations and deactivations within SESSION_CACHE_MS.
 */
const SESSION_CACHE_MS = 30_000;
const sessionCache = new Map<string, { user: SessionUser; v: number; until: number }>();

export function invalidateSessionCache(filter?: { sid?: string; userId?: string }) {
  if (!filter) return sessionCache.clear();
  for (const [k, e] of sessionCache) if (k === filter.sid || e.user.id === filter.userId) sessionCache.delete(k);
}

export const getUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, authSecret(), { algorithms: ["HS256"] });
    const sid = typeof payload.sid === "string" ? payload.sid : "";
    if (!payload.sub || !sid) return null;
    const hit = sessionCache.get(sid);
    if (hit && hit.until > Date.now() && hit.user.id === payload.sub && hit.v === payload.v) return hit.user;
    const db = await getDb();
    const [row] = await db
      .select({ u: users, lastSeenAt: userSessions.lastSeenAt })
      .from(userSessions)
      .innerJoin(users, eq(users.id, userSessions.userId))
      .where(and(eq(userSessions.id, sid), eq(userSessions.userId, payload.sub), isNull(userSessions.revokedAt)))
      .limit(1);
    const u = row?.u;
    if (!u || !u.active || u.sessionVersion !== payload.v) {
      console.log(`auth.reject ${!u ? "no-session" : !u.active ? "inactive" : "version"}`);
      sessionCache.delete(sid);
      return null;
    }
    if (Date.now() - row.lastSeenAt.getTime() > 5 * 60_000) {
      db.update(userSessions).set({ lastSeenAt: new Date() }).where(eq(userSessions.id, sid)).catch(() => {});
    }
    const user: SessionUser = { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, outletId: u.outletId, sessionId: sid };
    if (sessionCache.size > 5000) sessionCache.clear();
    sessionCache.set(sid, { user, v: u.sessionVersion, until: Date.now() + SESSION_CACHE_MS });
    return user;
  } catch (e) {
    console.log(`auth.reject error ${(e as Error)?.name ?? "unknown"}`);
    return null;
  }
});

export class AuthzError extends Error {
  constructor(message = "You do not have permission to do this.") {
    super(message);
    this.name = "AuthzError";
  }
}

/** Staff pages: redirect to login when signed out, to /forbidden without permission. */
export async function requirePage(perm?: Permission): Promise<SessionUser> {
  const u = await timed("auth.getUser", getUser());
  if (!u) redirect("/login");
  if (perm && !can(u.role, perm)) redirect("/forbidden");
  return u;
}

/** Server actions / route handlers: throws AuthzError instead of redirecting. */
export async function requirePerm(perm: Permission): Promise<SessionUser> {
  const u = await getUser();
  if (!u) throw new AuthzError("Your session has expired. Please sign in again.");
  if (!can(u.role, perm)) throw new AuthzError();
  return u;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim();
}
