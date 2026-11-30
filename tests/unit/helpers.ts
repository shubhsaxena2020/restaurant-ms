import { readFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import type { DB } from "@/db";
import * as s from "@/db/schema";
import { seed } from "@/db/seed";
import { clearSettingsCache } from "@/lib/settings";

/** SQL statements of every drizzle migration, in order. */
export function migrationStatements(): string[] {
  const dir = join(process.cwd(), "drizzle");
  const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
  return journal.entries.flatMap((e) =>
    readFileSync(join(dir, `${e.tag}.sql`), "utf8")
      .split("--> statement-breakpoint")
      .map((x) => x.trim())
      .filter(Boolean),
  );
}

/** Fresh in-memory Postgres (PGlite), migrated. PGlite runs one query at a time: races are tested on real Postgres. */
export async function createTestDb(): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite();
  for (const st of migrationStatements()) await client.exec(st);
  clearSettingsCache();
  return drizzle(client, { schema: s }) as unknown as DB;
}

/** Migrated DB with the demo dataset (short history) and handy lookups. */
export async function fixture(dbIn?: DB, opts: { days?: number; live?: boolean } = {}) {
  const db = dbIn ?? (await createTestDb());
  clearSettingsCache();
  await seed(db, { days: opts.days ?? 0, live: opts.live ?? false });
  const [swn] = await db.select().from(s.outlets).where(eq(s.outlets.code, "SWN"));
  const [kkd] = await db.select().from(s.outlets).where(eq(s.outlets.code, "KKD"));
  const owner = (await db.select().from(s.users).where(eq(s.users.role, "owner")))[0];
  const captain = (await db.select().from(s.users).where(eq(s.users.email, "captain@kesar.demo")))[0];
  const item = async (code: string) => {
    const [it] = await db.select().from(s.menuItems).where(eq(s.menuItems.shortCode, code));
    const vars = await db.select().from(s.itemVariants).where(eq(s.itemVariants.itemId, it.id));
    return { ...it, variants: vars };
  };
  const ing = async (name: string) => (await db.select().from(s.ingredients).where(eq(s.ingredients.name, name)))[0];
  const stockOf = async (outletId: string, ingredientId: string) => Number((await db.select().from(s.stock).where(and(eq(s.stock.outletId, outletId), eq(s.stock.ingredientId, ingredientId))))[0]?.qty ?? 0);
  const freeTables = async (outletId: string) => db.select().from(s.tables).where(eq(s.tables.outletId, outletId));
  const actor = { userId: owner.id, userName: owner.name };
  return { db, swn, kkd, owner, captain, actor, item, ing, stockOf, freeTables };
}
