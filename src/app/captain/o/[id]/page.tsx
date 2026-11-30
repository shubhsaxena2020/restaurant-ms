import Link from "next/link";
import { notFound } from "next/navigation";
import { Printer } from "lucide-react";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { formatINR } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { OrderComposer } from "@/components/order/order-composer";
import { orderUiProps } from "@/server/order-props";
import { loadCatalog, loadFloor, loadOrder } from "@/server/views";
import { AutoRefresh } from "@/components/auto-refresh";

export default async function CaptainOrder({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("orders.take");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const outletId = await opOutlet(db, user);
  const [order, catalog, floor, ui] = await Promise.all([loadOrder(db, id), loadCatalog(db, outletId), loadFloor(db, outletId), orderUiProps(db, user, outletId)]);
  if (!order || order.outletId !== outletId) notFound();
  const tables = floor.tables.map((t) => ({ id: t.id, name: t.name, status: t.status, orderId: t.orderId }));
  const openBills = order.bills.filter((b) => b.status !== "void");
  return (
    <div className="grid gap-3">
      <AutoRefresh ms={10_000} />
      <Link href="/captain" className="text-sm text-muted-foreground">
        ← All tables
      </Link>
      {openBills.length > 0 && (
        <div className="grid gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3" data-testid="captain-bills">
          {openBills.map((b) => (
            <div key={b.id} className="flex items-center justify-between gap-2 text-sm">
              <span>
                Bill {b.number} · <b>{formatINR(b.total)}</b> · {b.status === "settled" ? "paid" : "to collect"}
              </span>
              <Button asChild size="sm" variant="outline">
                <Link href={`/print/bill/${b.id}`} target="_blank">
                  <Printer /> Print
                </Link>
              </Button>
            </div>
          ))}
          {order.status === "billed" && <p className="text-xs text-amber-900">The cashier settles the payment. To add items, ask a manager to reopen the bill.</p>}
        </div>
      )}
      <OrderComposer key={order.id} order={order} catalog={catalog} perms={ui.composer} reasons={ui.reasons} tables={tables} layout="phone" />
    </div>
  );
}
