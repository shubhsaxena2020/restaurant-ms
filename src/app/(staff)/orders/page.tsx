import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { bills, orders, tables } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { getSetting } from "@/lib/settings";
import { businessDate, fmtDate, istTime } from "@/lib/time";
import { formatINR } from "@/lib/money";
import { EmptyState, ORDER_TYPE_LABEL, PageHeader, Section, SOURCE_LABEL, StatusBadge } from "@/components/kit";
import { NativeSelect } from "@/components/form";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Orders & bills" };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ date?: string; status?: string; type?: string; q?: string }> }) {
  const user = await requirePage("orders.view");
  const db = await getDb();
  const [outletId, ops, sp] = await Promise.all([opOutlet(db, user), getSetting(db, "ops"), searchParams]);
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : businessDate(new Date(), ops.dayCutoffHour);
  const conds: SQL[] = [eq(orders.outletId, outletId), eq(orders.businessDate, date)];
  if (sp.status && ["open", "billed", "settled", "cancelled", "merged"].includes(sp.status)) conds.push(eq(orders.status, sp.status as "open"));
  if (sp.type && ["dine_in", "takeaway", "delivery", "online"].includes(sp.type)) conds.push(eq(orders.type, sp.type as "dine_in"));
  const q = (sp.q ?? "").trim().slice(0, 40);
  const rows = await db
    .select({
      id: orders.id,
      number: orders.number,
      type: orders.type,
      source: orders.source,
      status: orders.status,
      createdAt: orders.createdAt,
      guests: orders.guests,
      table: tables.name,
      customerName: orders.customerName,
      billNos: sql<string>`coalesce((select string_agg(b.number, ', ') from bills b where b.order_id = ${orders.id}), '')`,
      total: sql<number>`coalesce((select sum(b.total) from bills b where b.order_id = ${orders.id} and b.status <> 'void'),0)::int`,
    })
    .from(orders)
    .leftJoin(tables, eq(tables.id, orders.tableId))
    .where(and(...conds, q ? or(ilike(orders.customerName, `%${q}%`), sql`exists (select 1 from bills b where b.order_id = ${orders.id} and b.number ilike ${"%" + q + "%"})`, sql`${orders.number}::text = ${q}`) : undefined))
    .orderBy(desc(orders.createdAt))
    .limit(300);
  const voids = await db.select({ n: sql<number>`count(*)::int` }).from(bills).where(and(eq(bills.outletId, outletId), eq(bills.businessDate, date), inArray(bills.status, ["void"])));
  return (
    <div className="grid gap-4">
      <PageHeader title="Orders & bills" description={`Business day ${fmtDate(date)} (day changes at ${String(ops.dayCutoffHour).padStart(2, "0")}:00). ${rows.length} orders · ${voids[0]?.n ?? 0} void bills.`} />
      <form className="flex flex-wrap items-end gap-2 rounded-xl border bg-white p-3" method="get">
        <label className="grid gap-1 text-xs">
          Business date
          <input type="date" name="date" defaultValue={date} className="h-8 rounded-lg border px-2 text-sm" />
        </label>
        <label className="grid gap-1 text-xs">
          Status
          <NativeSelect name="status" defaultValue={sp.status ?? ""}>
            <option value="">All</option>
            {["open", "billed", "settled", "cancelled", "merged"].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-xs">
          Type
          <NativeSelect name="type" defaultValue={sp.type ?? ""}>
            <option value="">All</option>
            {Object.entries(ORDER_TYPE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-xs">
          Search
          <input name="q" defaultValue={q} placeholder="Bill no., order no., name" className="h-8 w-52 rounded-lg border px-2 text-sm" />
        </label>
        <Button type="submit" size="sm">
          Show
        </Button>
      </form>
      <Section bodyClassName="p-0">
        {rows.length ? (
          <div className="overflow-x-auto" tabIndex={0}>
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Order</th>
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Table / guest</th>
                  <th className="px-3 py-2">Bill</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-stone-50">
                    <td className="px-3 py-2 font-medium">
                      <Link href={`/orders/${r.id}`} className="underline-offset-2 hover:underline">
                        #{r.number}
                      </Link>
                    </td>
                    <td className="px-3 py-2 tabular">{istTime(r.createdAt)}</td>
                    <td className="px-3 py-2">
                      {ORDER_TYPE_LABEL[r.type]} <span className="text-xs text-muted-foreground">· {SOURCE_LABEL[r.source]}</span>
                    </td>
                    <td className="px-3 py-2">{r.table ? `Table ${r.table}${r.guests ? ` · ${r.guests} pax` : ""}` : r.customerName || "—"}</td>
                    <td className="px-3 py-2 font-mono text-xs">{r.billNos || "—"}</td>
                    <td className="px-3 py-2 text-right tabular">{r.total ? formatINR(r.total) : "—"}</td>
                    <td className="px-3 py-2">
                      <StatusBadge status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No orders for this filter" />
        )}
      </Section>
    </div>
  );
}
