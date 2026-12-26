/**
 * Rebuilds the DEMO dataset around "now". Keeps login accounts, sessions, outlets (ids) and
 * settings; replaces everything else. One transaction: it either fully happens or not at all.
 */
import { and, desc, eq, getTableName, gt, like, not, sql } from "drizzle-orm";
import { keepPool, type DB } from "./index";
import * as s from "./schema";
import { seed, type Reuse } from "./seed";
import { businessDate } from "@/lib/time";

export const DEMO_GSTIN = "09AAAAA0000A1Z5";

/** Children before parents (foreign keys). users, user_sessions, outlets and settings are not listed: they stay. */
export const RESET_TABLES = [
  s.loyaltyLedger, s.payments, s.billItems, s.bills, s.aggregatorOrders, s.qrOrders, s.tableRequests, s.orderItems, s.kots, s.reservations, s.orders, s.waitlist,
  s.dayCloses, s.cashMoves, s.stockMoves, s.stock, s.purchaseLines, s.purchases, s.recipeLines, s.itemOutlets, s.itemAddonGroups, s.itemVariants, s.addons, s.addonGroups,
  s.menuItems, s.menuCategories, s.ingredients, s.suppliers, s.stations, s.tables, s.floors, s.reviews, s.attendance, s.roster, s.auditLog, s.aiInteractions, s.counters, s.customers,
] as const;

export type Plan = { table: string; delete: number; insert: number }[];

/** Throws unless the data itself looks like the demo: the demo owner exists and no outlet has a real GSTIN. */
export async function assertDemoDb(db: DB) {
  const [owner] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, "owner@kesar.demo"));
  const outlets = await db.select({ code: s.outlets.code, gstin: s.outlets.gstin }).from(s.outlets);
  const codes = outlets.map((o) => o.code);
  if (!owner || !codes.includes("SWN") || !codes.includes("KKD")) throw new Error("Refusing: this is not the demo database (demo owner or demo outlets are missing).");
  if (outlets.some((o) => o.gstin !== DEMO_GSTIN)) throw new Error("Refusing: an outlet has a GSTIN other than the demo placeholder, so this may be a real restaurant.");
}

async function counts(db: DB) {
  const out: number[] = [];
  for (const t of RESET_TABLES) out.push((await db.select({ n: sql<number>`count(*)::int` }).from(t))[0].n);
  return out;
}

async function reuseIds(db: DB): Promise<Reuse> {
  const [outlets, tables, users] = await Promise.all([
    db.select().from(s.outlets),
    db.select({ id: s.tables.id, name: s.tables.name, code: s.outlets.code }).from(s.tables).innerJoin(s.outlets, eq(s.outlets.id, s.tables.outletId)),
    db.select({ id: s.users.id, email: s.users.email, phone: s.users.phone }).from(s.users),
  ]);
  return {
    outlets: new Map(outlets.map((o) => [o.code, o.id])),
    tables: new Map(tables.map((t) => [`${t.code}/${t.name}`, t.id])),
    users: new Map(users.flatMap((u) => [u.email?.toLowerCase(), u.phone].flatMap((k) => (k ? [[k, u.id] as const] : [])))),
  };
}

const ROLLBACK = Symbol("dry run");

/** `apply: false` does the whole rebuild and rolls it back, so the printed counts are the real ones. */
export async function resetDemo(db: DB, opts: { apply: boolean; days?: number; now?: Date; onPlan?: (plan: Plan) => void; onlyIf?: (tx: DB) => Promise<boolean> }): Promise<Plan | null> {
  let plan: Plan | null = null;
  try {
    await db.transaction(async (t) => {
      const tx = t as unknown as DB;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('rms-demo-reset'))`);
      if (opts.onlyIf && !(await opts.onlyIf(tx))) return;
      await assertDemoDb(tx);
      const reuse = await reuseIds(tx);
      const before = await counts(tx);
      for (const table of RESET_TABLES) await tx.delete(table);
      await seed(tx, { days: opts.days ?? 60, now: opts.now, reuse });
      const after = await counts(tx);
      plan = RESET_TABLES.map((table, i) => ({ table: getTableName(table), delete: before[i], insert: after[i] }));
      opts.onPlan?.(plan);
      if (!opts.apply) throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
  return plan;
}

const HOUR = 3_600_000;

/** True when the demo data is over 2 hours old (or from an earlier business day) and nobody has changed anything for 30 minutes. */
export async function demoIsStale(db: DB, now = new Date()) {
  const [built] = await db.select({ at: s.auditLog.at }).from(s.auditLog).where(eq(s.auditLog.action, "seed.demo")).orderBy(desc(s.auditLog.at)).limit(1);
  if (built && now.getTime() - built.at.getTime() < 2 * HOUR && businessDate(built.at) === businessDate(now)) return false;
  const [busy] = await db.select({ id: s.auditLog.id }).from(s.auditLog).where(and(gt(s.auditLog.at, new Date(now.getTime() - HOUR / 2)), not(like(s.auditLog.action, "auth.%")), not(eq(s.auditLog.action, "seed.demo")))).limit(1);
  return !busy;
}

/**
 * Self-refresh for the hosted demo, run at sign-in. OFF unless DEMO_AUTO_REFRESH=1 and the demo
 * banner is on. A failure never blocks signing in.
 */
export async function refreshDemoIfStale(db: DB): Promise<boolean> {
  if (process.env.DEMO_AUTO_REFRESH !== "1" || process.env.SHOW_DEMO_BANNER !== "1") return false;
  try {
    if (!(await demoIsStale(db))) return false;
    // Checked again under the lock, so two people signing in together rebuild once.
    return (await keepPool(() => resetDemo(db, { apply: true, days: 35, onlyIf: (tx) => demoIsStale(tx) }))) !== null;
  } catch (e) {
    console.error("demo refresh failed:", (e as Error).message.slice(0, 300));
    return false;
  }
}
