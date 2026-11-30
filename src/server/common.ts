import { getSetting } from "@/lib/settings";
import { businessDate } from "@/lib/time";
import type { Executor } from "@/db";

/** Postgres unique-violation (23505), also when wrapped by Drizzle. */
export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur; i++) {
    const c = cur as { code?: string; constraint_name?: string; constraint?: string; message?: string; cause?: unknown };
    if (c.code === "23505") return !constraint || c.constraint_name === constraint || c.constraint === constraint || Boolean(c.message?.includes(constraint));
    cur = c.cause;
  }
  return false;
}

/** Current business date (after the configured day cut-off). */
export async function bizDate(db: Executor, now: Date = new Date()): Promise<string> {
  const ops = await getSetting(db, "ops");
  return businessDate(now, ops.dayCutoffHour);
}

export type Actor = { userId: string | null; userName?: string };
