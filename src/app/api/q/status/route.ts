import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { withReadRetry } from "@/db/retry";
import { qrOrders } from "@/db/schema";
import { verifyTableToken } from "@/lib/sign";

export const dynamic = "force-dynamic";

/** Status of the guest's own QR orders (only ids placed from this table token; no other data). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const tableId = verifyTableToken(u.searchParams.get("t") ?? "");
  const ids = (u.searchParams.get("ids") ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 10);
  if (!tableId || !ids.length) return Response.json({ orders: [] });
  const rows = await withReadRetry(async () => {
    const db = await getDb();
    return db.select({ id: qrOrders.id, status: qrOrders.status }).from(qrOrders).where(and(eq(qrOrders.tableId, tableId), inArray(qrOrders.id, ids)));
  });
  return Response.json({ orders: rows }, { headers: { "cache-control": "no-store" } });
}
