import { sql } from "drizzle-orm";
import { dbConfigured, getDb } from "@/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const t = performance.now();
  if (!dbConfigured()) return Response.json({ ok: false, db: "not-configured" }, { status: 503 });
  try {
    const db = await getDb();
    await db.execute(sql`select 1`);
    return Response.json({ ok: true, db: "postgres", ms: Math.round(performance.now() - t), region: process.env.VERCEL_REGION ?? "local", build: process.env.RMS_BUILD ?? "" });
  } catch (e) {
    console.error("health: db error", (e as Error).name);
    return Response.json({ ok: false, db: "unreachable" }, { status: 503 });
  }
}
