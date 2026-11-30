/** Loads the DEMO dataset into DATABASE_URL (skips if any user exists). SEED_DAYS=60 by default. */
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "../src/db/schema";
import { migrateDbUrl } from "../src/db/url";
import { seed } from "../src/db/seed";
import { redact } from "./run-migrations";

async function main() {
  const url = migrateDbUrl();
  if (!url) throw new Error("Set DATABASE_URL");
  const client = postgres(url, { max: 4, prepare: false, onnotice: () => {} });
  const t = Date.now();
  const r = await seed(drizzle(client, { schema }) as never, { days: Number(process.env.SEED_DAYS ?? 60) });
  console.log(r.skipped ? "seed skipped (users exist)" : `seeded ${r.bills} bills in ${Math.round((Date.now() - t) / 1000)}s`);
  await client.end();
}
main().catch((e) => {
  const err = e as Error & { cause?: Error };
  console.error(redact(err.cause?.message ?? err.message).slice(0, 2000));
  process.exit(1);
});
