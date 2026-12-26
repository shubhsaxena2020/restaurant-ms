/**
 * Demo reset. Dry run by default:
 *   DATABASE_URL=… npm run demo:reset
 * It prints the target and its confirmation code; to write:
 *   DATABASE_URL=… npm run demo:reset -- --apply --confirm=<code>
 * DEMO_DAYS sets the length of the sales history (default 60).
 */
import { createHash } from "node:crypto";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "../src/db/schema";
import { migrateDbUrl } from "../src/db/url";
import { resetDemo } from "../src/db/demo-reset";
import { redact } from "./run-migrations";

async function main() {
  const url = migrateDbUrl();
  if (!url) throw new Error("Set DATABASE_URL");
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const u = new URL(url);
  // The hash tells apart databases that share a pooler host (no credential is printed).
  const code = `${u.hostname}${u.pathname}#${createHash("sha256").update(`${u.username}@${u.host}${u.pathname}`).digest("hex").slice(0, 8)}`;
  console.log(`target: ${code}`);
  const confirm = args.find((a) => a.startsWith("--confirm="))?.slice("--confirm=".length);
  if (apply && confirm !== code) throw new Error(`Refusing: --apply needs --confirm=${code} (check that this is the demo database).`);
  const client = postgres(url, { max: 1, prepare: false, connect_timeout: 15, onnotice: () => {} });
  try {
    const t = Date.now();
    await resetDemo(drizzle(client, { schema }), {
      apply,
      days: Number(process.env.DEMO_DAYS ?? 60),
      onPlan: (plan) => {
        console.log("kept: users, user_sessions, outlets (same ids), settings. Table ids are kept, so printed QR codes still work.");
        console.table(plan);
      },
    });
    console.log(`${apply ? "DONE: the demo data was replaced" : "DRY RUN: rolled back, nothing changed"} (${Math.round((Date.now() - t) / 1000)}s)`);
  } finally {
    await client.end({ timeout: 2 });
  }
}
main().catch((e) => {
  const err = e as Error & { cause?: Error };
  console.error(redact(err.cause?.message ?? err.message).slice(0, 2000));
  process.exit(1);
});
