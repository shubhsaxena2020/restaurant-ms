import { getDb } from "@/db";
import { withReadRetry } from "@/db/retry";
import { getUser } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { can } from "@/lib/permissions";
import { kdsTickets } from "@/server/kitchen";

export const dynamic = "force-dynamic";

/** Live tickets for the kitchen display (polled every few seconds). */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || !can(u.role, "kds.view")) return Response.json({ error: "unauthorized" }, { status: 401 });
  const station = new URL(req.url).searchParams.get("station");
  const st = station && /^[A-Z0-9_]{1,20}$/.test(station) ? station : null;
  const data = await withReadRetry(async () => {
    const db = await getDb();
    const outletId = await opOutlet(db, u);
    return kdsTickets(db, outletId, st, new Date(Date.now() - 18 * 3600_000));
  });
  return Response.json({ ...data, now: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
}
