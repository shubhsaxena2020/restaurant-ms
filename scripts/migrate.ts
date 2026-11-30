/** Applies migrations to MIGRATE_DATABASE_URL / POSTGRES_URL_NON_POOLING / DATABASE_URL (direct URL preferred). */
import { migrateDbUrl } from "../src/db/url";
import { redact, runMigrations } from "./run-migrations";

const url = migrateDbUrl();
if (!url) {
  console.error("Set MIGRATE_DATABASE_URL, POSTGRES_URL_NON_POOLING or DATABASE_URL");
  process.exit(1);
}
runMigrations(url)
  .then(() => console.log("migrations applied"))
  .catch((e) => {
    console.error("migration failed:", redact((e as Error).message));
    process.exit(1);
  });
