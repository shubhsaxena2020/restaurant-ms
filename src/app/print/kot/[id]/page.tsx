import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, eq, or } from "drizzle-orm";
import { getDb } from "@/db";
import { kots, orderItems, orders, stations, tables, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { fmtDateTime } from "@/lib/time";
import { AutoPrint } from "@/components/auto-print";
import { ORDER_TYPE_LABEL } from "@/components/kit";

export const metadata: Metadata = { title: "KOT" };

/** Kitchen order ticket in the station printer's width (58/80 mm from Settings → Stations). */
export default async function PrintKot({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("orders.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [row] = await db.select({ k: kots, o: orders, table: tables.name, by: users.name }).from(kots).innerJoin(orders, eq(orders.id, kots.orderId)).leftJoin(tables, eq(tables.id, orders.tableId)).leftJoin(users, eq(users.id, kots.createdBy)).where(eq(kots.id, id)).limit(1);
  if (!row || (user.role !== "owner" && user.outletId && user.outletId !== row.k.outletId)) notFound();
  const [items, [st]] = await Promise.all([
    db.select().from(orderItems).where(or(eq(orderItems.kotId, id), eq(orderItems.cancelKotId, id))),
    db.select().from(stations).where(and(eq(stations.outletId, row.k.outletId), eq(stations.code, row.k.stationCode))).limit(1),
  ]);
  const { k, o } = row;
  const shown = k.kind === "cancel" ? items.filter((i) => i.cancelKotId === id) : items.filter((i) => i.kotId === id);
  return (
    <div className="ticket-page flex justify-center bg-stone-200 py-6 print:bg-white print:py-0">
      <AutoPrint />
      <article className={`ticket ticket-${st?.paperWidth === 58 ? 58 : 80} bg-white p-3 text-[12px] leading-snug shadow print:shadow-none`} data-testid="printed-kot">
        <p className="text-center text-[15px] font-bold">{k.kind === "cancel" ? "*** CANCEL KOT ***" : "KOT"} #{k.number}</p>
        <p className="text-center font-semibold">{st?.name ?? k.stationCode}</p>
        <div className="mt-1 border-y border-dashed border-black py-0.5">
          <p className="text-[14px] font-bold">{o.tableId ? `TABLE ${row.table}` : `${ORDER_TYPE_LABEL[o.type].toUpperCase()} #${o.number}`}</p>
          <p>{fmtDateTime(k.createdAt)} · {row.by ?? "System"}</p>
          {o.notes && <p>{o.notes}</p>}
        </div>
        <ul className="mt-1 space-y-1">
          {shown.map((i) => (
            <li key={i.id}>
              <p className="text-[14px] font-bold">
                {i.qty} × {i.name}
                {i.variantName ? ` (${i.variantName})` : ""}
              </p>
              {(i.addons.length > 0 || i.notes) && <p className="pl-4">↳ {[...i.addons.map((a) => a.name), i.notes].filter(Boolean).join(", ")}</p>}
              {k.kind === "cancel" && <p className="pl-4">Reason: {i.cancelReason}</p>}
            </li>
          ))}
        </ul>
      </article>
    </div>
  );
}
