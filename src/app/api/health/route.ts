import { sql } from "drizzle-orm";
import { dbConfigured, getDb } from "@/db";
import { appDbUrl } from "@/db/url";
import { dbErrorKind, withReadRetry } from "@/db/retry";

export const dynamic = "force-dynamic";

export async function GET() {
  const t = performance.now();
  if (!dbConfigured()) return Response.json({ ok: false, db: "not-configured" }, { status: 503 });
  try {
    await withReadRetry(async () => {
      const db = await getDb();
      await db.execute(sql`select 1`);
    });
    return Response.json({ ok: true, db: "postgres", ms: Math.round(performance.now() - t), region: process.env.VERCEL_REGION ?? "local", build: process.env.RMS_BUILD ?? "", dbLocal: /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(appDbUrl() ?? "") });
  } catch (e) {
    const kind = dbErrorKind(e);
    console.error("health: db error", (e as Error).name, (e as { code?: string }).code ?? "");
    return Response.json({ ok: false, db: kind }, { status: 503 });
  }
}
