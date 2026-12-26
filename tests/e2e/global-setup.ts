import type { FullConfig } from "@playwright/test";

/**
 * These tests write data. They may only run against a local app on a local
 * database, never against the live demo.
 */
export default async function globalSetup(config: FullConfig) {
  const base = config.projects[0].use.baseURL!;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname);
  const health = local ? await (await fetch(new URL("/api/health", base))).json() : null;
  if (!health?.dbLocal) throw new Error(`Refusing to run E2E against ${base}: it must be a local app with a local database (the tests write data).`);
}
