import { cookies } from "next/headers";
import { asc, eq } from "drizzle-orm";
import type { DB } from "@/db";
import { outlets } from "@/db/schema";
import type { SessionUser } from "./auth";
import { can } from "./permissions";

export const OUTLET_COOKIE = "rms_outlet";
const UUID = /^[0-9a-f-]{36}$/;

/**
 * Outlet scope for reports and lists: the owner picks an outlet (or "all") with the switcher;
 * everyone else is pinned to their own outlet (or sees all if unassigned).
 */
export async function scopeOutlet(user: SessionUser): Promise<string | null> {
  if (!can(user.role, "outlets.all")) return user.outletId;
  const v = (await cookies()).get(OUTLET_COOKIE)?.value;
  return v && v !== "all" && UUID.test(v) ? v : null;
}

let firstCache: { id: string; until: number } | null = null;

/** Outlet for operational screens (POS, floor, KDS), which always need exactly one outlet. */
export async function opOutlet(db: DB, user: SessionUser): Promise<string> {
  const scoped = await scopeOutlet(user);
  if (scoped) return scoped;
  if (user.outletId) return user.outletId;
  if (firstCache && firstCache.until > Date.now()) return firstCache.id;
  const [o] = await db.select({ id: outlets.id }).from(outlets).where(eq(outlets.active, true)).orderBy(asc(outlets.createdAt)).limit(1);
  if (!o) throw new Error("No outlet configured");
  firstCache = { id: o.id, until: Date.now() + 60_000 };
  return o.id;
}
