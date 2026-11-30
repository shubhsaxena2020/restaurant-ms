import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLog } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { fmtDateTime } from "@/lib/time";
import { PageHeader, Section } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { BillPanel } from "@/components/order/bill-panel";
import { OrderComposer } from "@/components/order/order-composer";
import { orderUiProps } from "@/server/order-props";
import { loadCatalog, loadFloor, loadOrder } from "@/server/views";
import { AutoRefresh } from "@/components/auto-refresh";

export const metadata: Metadata = { title: "Order" };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("orders.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const order = await loadOrder(db, id);
  if (!order || (user.role !== "owner" && user.outletId && user.outletId !== order.outletId)) notFound();
  const [catalog, floor, ui, trail] = await Promise.all([
    loadCatalog(db, order.outletId),
    loadFloor(db, order.outletId),
    orderUiProps(db, user, order.outletId, order.bills.map((b) => b.id)),
    can(user.role, "audit.view") || can(user.role, "bills.void")
      ? db.select().from(auditLog).where(and(eq(auditLog.entityId, id))).orderBy(desc(auditLog.at)).limit(30)
      : Promise.resolve([]),
  ]);
  const tables = floor.tables.map((t) => ({ id: t.id, name: t.name, status: t.status, orderId: t.orderId }));
  const live = ["open", "billed"].includes(order.status);
  return (
    <div className="grid gap-4">
      {live && <AutoRefresh ms={10_000} />}
      <PageHeader
        title={order.tableName ? `Table ${order.tableName} · #${order.number}` : `Order #${order.number}`}
        description={`${order.outletName} · opened ${fmtDateTime(order.createdAt)}${order.closedAt ? ` · closed ${fmtDateTime(order.closedAt)}` : ""}`}
        back={{ href: "/orders", label: "Orders" }}
        actions={
          can(user.role, "pos.use") && live ? (
            <Button asChild variant="outline">
              <Link href={`/pos?order=${order.id}`}>Open in POS</Link>
            </Button>
          ) : null
        }
      />
      {order.status === "open" ? (
        <OrderComposer key={order.id} order={order} catalog={catalog} perms={ui.composer} reasons={ui.reasons} tables={tables} layout="desktop" />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <BillPanel order={order} perms={ui.billPerms} cfg={ui.billCfg} />
          <OrderComposer key={order.id} order={order} catalog={catalog} perms={ui.composer} reasons={ui.reasons} tables={tables} layout="phone" />
        </div>
      )}
      {trail.length > 0 && (
        <Section title="Activity on this order">
          <ul className="space-y-1 text-sm">
            {trail.map((a) => (
              <li key={a.id} className="flex flex-wrap gap-2">
                <span className="tabular text-muted-foreground">{fmtDateTime(a.at)}</span>
                <span className="font-medium">{a.action}</span>
                <span>{a.userName}</span>
                <span className="text-xs text-muted-foreground">{JSON.stringify(a.details)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
