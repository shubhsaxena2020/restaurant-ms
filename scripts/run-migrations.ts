import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { LOCKDOWN_SQL } from "../src/db/lockdown";

/** Applies drizzle/ migrations, then locks the schema down for Supabase's public roles. */
export async function runMigrations(url: string) {
  const client = postgres(url, { max: 1, prepare: false, connect_timeout: 15, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe(LOCKDOWN_SQL);
  } finally {
    await client.end({ timeout: 2 });
  }
}

export const redact = (msg: string | undefined) => (msg ?? "").replace(/postgres(ql)?:\/\/\S+/g, "postgres://***");
