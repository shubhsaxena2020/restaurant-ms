import type { Metadata } from "next";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { qrOrders, tables } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "@/components/kit";
import { OnlineBoard } from "@/components/online/online-board";
import { listAggregatorOrders } from "@/server/online";
import { loadCatalog } from "@/server/views";

export const metadata: Metadata = { title: "Online & QR orders" };

export default async function OnlinePage() {
  const user = await requirePage("online.view");
  const db = await getDb();
  const outletId = await opOutlet(db, user);
  const [agg, qr, cfg, catalog] = await Promise.all([
    listAggregatorOrders(db, outletId),
    db
      .select({ q: qrOrders, table: tables.name })
      .from(qrOrders)
      .innerJoin(tables, eq(tables.id, qrOrders.tableId))
      .where(and(eq(qrOrders.outletId, outletId), inArray(qrOrders.status, ["pending", "accepted", "rejected"])))
      .orderBy(desc(qrOrders.createdAt))
      .limit(30),
    getSettings(db, ["reasons", "aggregators"]),
    loadCatalog(db, outletId, { includeUnavailable: true }),
  ]);
  const names = new Map(catalog.items.map((i) => [i.id, i]));
  return (
    <div className="grid gap-4">
      <PageHeader
        title="Online & QR orders"
        description="Swiggy/Zomato orders arrive here (simulated: there is no public aggregator API for independent restaurants; a signed webhook accepts orders from an integrator). Accept before the timer runs out or the platform auto-rejects."
      />
      <OnlineBoard
        agg={agg.map((a) => ({ ...a, receivedAt: a.receivedAt.toISOString(), acceptBy: a.acceptBy.toISOString(), acceptedAt: a.acceptedAt?.toISOString() ?? null, readyAt: a.readyAt?.toISOString() ?? null, pickedAt: a.pickedAt?.toISOString() ?? null }))}
        qr={qr.map(({ q, table }) => ({
          id: q.id,
          table,
          status: q.status,
          guestName: q.guestName,
          createdAt: q.createdAt.toISOString(),
          rejectReason: q.rejectReason,
          lines: q.items.map((i) => {
            const it = names.get(i.itemId);
            const v = it?.variants.find((x) => x.id === i.variantId);
            const addons = it?.addonGroups.flatMap((g) => g.addons).filter((a) => i.addonIds?.includes(a.id)).map((a) => a.name) ?? [];
            return `${i.qty} × ${it?.name ?? "Item"}${v ? ` (${v.name})` : ""}${addons.length ? ` + ${addons.join(", ")}` : ""}${i.notes ? ` · ${i.notes}` : ""}`;
          }),
        }))}
        rejectReasons={cfg.reasons.reject}
        canManage={can(user.role, "online.manage")}
        canQr={can(user.role, "qr.manage")}
        platforms={{ swiggy: cfg.aggregators.swiggy.enabled, zomato: cfg.aggregators.zomato.enabled }}
      />
    </div>
  );
}
