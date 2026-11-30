import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MonitorSmartphone } from "lucide-react";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { EmptyState } from "@/components/kit";
import { BillPanel } from "@/components/order/bill-panel";
import { OrderComposer } from "@/components/order/order-composer";
import { PosSidebar } from "@/components/order/pos-sidebar";
import { orderUiProps } from "@/server/order-props";
import { loadCatalog, loadFloor, loadOrder, loadRunningCounterOrders } from "@/server/views";

export const metadata: Metadata = { title: "POS" };

export default async function PosPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const user = await requirePage("pos.use");
  const db = await getDb();
  const outletId = await opOutlet(db, user);
  const sp = await searchParams;
  const orderId = sp.order && /^[0-9a-f-]{36}$/.test(sp.order) ? sp.order : null;
  const [catalog, floor, counter, order] = await Promise.all([loadCatalog(db, outletId), loadFloor(db, outletId), loadRunningCounterOrders(db, outletId), orderId ? loadOrder(db, orderId) : Promise.resolve(null)]);
  const ui = await orderUiProps(db, user, outletId, order?.bills.map((b) => b.id) ?? []);
  if (orderId && (!order || order.outletId !== outletId)) notFound();
  const tables = floor.tables.map((t) => ({ id: t.id, name: t.name, status: t.status, orderId: t.orderId }));
  return (
    <div className="grid gap-4 xl:h-[calc(100vh-8rem)] xl:grid-cols-[260px_minmax(0,1fr)]">
      <PosSidebar floors={floor.floors} tables={floor.tables} counter={counter} selected={order?.id ?? null} />
      <div className="min-h-0 overflow-y-auto">
        {!order ? (
          <EmptyState icon={MonitorSmartphone} title="Pick a table or start a takeaway" description="Green tables are free. Tap a table to open it, or start a takeaway/delivery order. Press / to search the menu." />
        ) : order.status === "open" ? (
          <OrderComposer key={order.id} order={order} catalog={catalog} perms={ui.composer} reasons={ui.reasons} tables={tables} layout="desktop" />
        ) : (
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            <BillPanel order={order} perms={ui.billPerms} cfg={ui.billCfg} />
            <OrderComposer key={order.id} order={order} catalog={catalog} perms={ui.composer} reasons={ui.reasons} tables={tables} layout="phone" />
          </div>
        )}
      </div>
    </div>
  );
}
