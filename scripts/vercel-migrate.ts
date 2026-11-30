/**
 * Runs during the Vercel build ("vercel-build"): migrates the attached database (direct URL, falling
 * back to the pooled one) and, when SEED_DEMO=1, loads DEMO data (the seed skips if users exist).
 * A production build without a database fails loudly: there is no in-memory fallback.
 */
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "../src/db/schema";
import { appDbUrl, migrateDbUrl } from "../src/db/url";
import { redact, runMigrations } from "./run-migrations";

async function seedIfAsked(url: string) {
  if (process.env.SEED_DEMO !== "1") return;
  const client = postgres(url, { max: 4, prepare: false, connect_timeout: 15, onnotice: () => {} });
  try {
    const { seed } = await import("../src/db/seed");
    const r = await seed(drizzle(client, { schema }) as never, { days: Number(process.env.SEED_DAYS ?? 60) });
    console.log("db: demo seed", r.skipped ? "skipped (users exist)" : `inserted (${r.bills} bills)`);
  } finally {
    await client.end({ timeout: 2 });
  }
}

async function main() {
  const direct = migrateDbUrl();
  if (!direct) {
    if (process.env.VERCEL_ENV === "production") throw new Error("No database configured for production (POSTGRES_URL / DATABASE_URL). Refusing to build an app without a database.");
    return console.log("db: no database configured, skipping migrations (preview/local build)");
  }
  let used = direct;
  try {
    await runMigrations(direct);
  } catch (e) {
    const pooled = appDbUrl();
    if (!pooled || pooled === direct) throw e;
    console.log("db: direct connection failed, retrying via the pooled URL:", (e as Error).name);
    await runMigrations(pooled);
    used = pooled;
  }
  console.log("db: migrations applied");
  await seedIfAsked(used);
}
main().catch((e) => {
  console.error("db:", redact((e as Error).message));
  process.exit(1);
});
