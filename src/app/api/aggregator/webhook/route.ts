import { getDb } from "@/db";
import { UserError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { verifyWebhook } from "@/lib/sign";
import { AggPayload, ingestAggregatorOrder } from "@/server/online";

export const dynamic = "force-dynamic";

/**
 * Inbound aggregator orders (simulated Swiggy/Zomato via an integrator). Body: AggPayload JSON;
 * header `x-signature` = hex HMAC-SHA256 of the raw body with AGGREGATOR_WEBHOOK_SECRET.
 * Idempotent: a re-delivered order returns 200 with duplicate=true.
 */
export async function POST(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  if (!rateLimit(`webhook:${ip}`, 120, 60_000).ok) return Response.json({ error: "rate limited" }, { status: 429 });
  const body = await req.text();
  if (body.length > 64_000) return Response.json({ error: "too large" }, { status: 413 });
  if (!verifyWebhook(body, req.headers.get("x-signature"))) return Response.json({ error: "bad signature" }, { status: 401 });
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return Response.json({ error: "invalid json" }, { status: 400 });
  }
  const parsed = AggPayload.safeParse(json);
  if (!parsed.success) return Response.json({ error: "invalid payload", issues: parsed.error.issues.slice(0, 5).map((i) => i.path.join(".") + ": " + i.message) }, { status: 422 });
  try {
    const r = await ingestAggregatorOrder(await getDb(), parsed.data);
    return Response.json({ ok: true, id: r.order.id, status: r.order.status, duplicate: r.duplicate });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: 422 });
    console.error("webhook failed", (e as Error).name);
    return Response.json({ error: "server error" }, { status: 500 });
  }
}
