import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { outlets, tables } from "@/db/schema";
import { getSettings } from "@/lib/settings";
import { verifyTableToken } from "@/lib/sign";
import { loadCatalog } from "@/server/views";
import { GuestMenu } from "./guest-menu";

export const metadata: Metadata = { title: "Menu" };
export const dynamic = "force-dynamic";

/** Public QR menu for one table (token = table id + HMAC). Guests see the menu, order, and call staff. */
export default async function GuestPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const tableId = verifyTableToken(decodeURIComponent(token));
  if (!tableId) notFound();
  const db = await getDb();
  const [row] = await db.select({ t: tables, o: outlets }).from(tables).innerJoin(outlets, eq(outlets.id, tables.outletId)).where(eq(tables.id, tableId)).limit(1);
  if (!row || !row.t.active || !row.o.active) notFound();
  const [catalog, cfg] = await Promise.all([loadCatalog(db, row.o.id, { includeUnavailable: true }), getSettings(db, ["brand", "ops", "billing"])]);
  return (
    <div style={{ ["--brand" as string]: cfg.brand.primaryColor }}>
      <GuestMenu
        token={decodeURIComponent(token)}
        brand={{ name: cfg.brand.name, tagline: cfg.brand.tagline }}
        outlet={{ name: row.o.name, fssai: row.o.fssai }}
        tableName={row.t.name}
        catalog={catalog}
        orderingEnabled={cfg.ops.qrOrderingEnabled}
        pricesNote={cfg.billing.pricesIncludeTax ? "Prices include GST." : "Prices exclude GST (5%)."}
        demo={process.env.SHOW_DEMO_BANNER === "1"}
      />
    </div>
  );
}
