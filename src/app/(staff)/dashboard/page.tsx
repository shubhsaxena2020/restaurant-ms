import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, ChefHat, IndianRupee, Package, ReceiptText, ShoppingBag, Users, UtensilsCrossed } from "lucide-react";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { kots, outlets } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opOutlet, scopeOutlet } from "@/lib/outlet";
import { can } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";
import { addDays, businessDate, daysBetween, fmtDate, istHour } from "@/lib/time";
import { formatINR, formatINRCompact } from "@/lib/money";
import { BarChart } from "@/components/charts";
import { PageHeader, Section, StatCard } from "@/components/kit";
import { anomaliesView } from "@/server/ai";
import { stockList } from "@/server/inventory";
import { byChannel, itemSales, salesByHour, salesSummary } from "@/server/stats";
import { loadFloor, pendingOnlineCount } from "@/server/views";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const user = await requirePage("dashboard.view");
  const db = await getDb();
  const [ops, scoped, op] = await Promise.all([getSetting(db, "ops"), scopeOutlet(user), opOutlet(db, user)]);
  const today = businessDate(new Date(), ops.dayCutoffHour);
  const lastWeek = addDays(today, -7);
  const sales = can(user.role, "dashboard.sales");
  const [t, hours, hoursLw, top, chan, floor, pending, stock, openKots, alerts, fssai] = await Promise.all([
    salesSummary(db, { from: today, to: today, outletId: scoped }),
    salesByHour(db, { from: today, to: today, outletId: scoped }),
    salesByHour(db, { from: lastWeek, to: lastWeek, outletId: scoped }),
    itemSales(db, { from: today, to: today, outletId: scoped }),
    byChannel(db, { from: today, to: today, outletId: scoped }),
    loadFloor(db, op),
    pendingOnlineCount(db, op),
    stockList(db, op),
    db.select({ n: sql<number>`count(*)::int` }).from(kots).where(and(eq(kots.outletId, op), inArray(kots.status, ["new", "preparing"]))),
    sales ? anomaliesView(db, { from: addDays(today, -30), to: today, outletId: scoped }) : Promise.resolve(null),
    db.select().from(outlets).where(and(eq(outlets.active, true), lte(outlets.fssaiExpiry, addDays(today, 60)))),
  ]);
  const low = stock.filter((s) => s.low);
  const busy = floor.tables.filter((x) => x.orderId).length;
  // Compare with last week's same weekday up to the same hour (today is still in progress).
  const nowHour = istHour(new Date());
  const lwSoFar = hoursLw.filter((x) => x.hour <= nowHour).reduce((s, x) => s + x.net, 0);
  const delta = lwSoFar ? Math.round(((t.net - lwSoFar) * 100) / lwSoFar) : null;
  const channels = new Map<string, { label: string; orders: number; net: number; online: boolean }>();
  for (const c of chan) {
    const label = c.type === "online" ? c.source : c.type.replace("_", "-");
    const cur = channels.get(label) ?? { label, orders: 0, net: 0, online: c.type === "online" };
    cur.orders += c.orders;
    cur.net += c.net;
    channels.set(label, cur);
  }
  const H = Array.from({ length: 14 }, (_, i) => i + 10);
  return (
    <div className="grid gap-5">
      <PageHeader title="Today" description={`Business day ${fmtDate(today)} · compared with the same weekday last week (${fmtDate(lastWeek)}).`} />
      {(fssai.length > 0 || (alerts && alerts.staff.length > 0) || low.length > 0) && (
        <div className="grid gap-2">
          {fssai.map((o) => (
            <p key={o.id} className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
              <AlertTriangle className="size-4" /> FSSAI licence of {o.name} expires on {fmtDate(o.fssaiExpiry)} ({daysBetween(today, o.fssaiExpiry!)} days). Renew it before it lapses.
            </p>
          ))}
          {alerts && alerts.staff.length > 0 && (
            <Link href="/ai#anomalies" className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 hover:bg-amber-100">
              <AlertTriangle className="size-4" /> {alerts.staff.length} unusual void/discount pattern{alerts.staff.length > 1 ? "s" : ""} in the last 30 days (e.g. {alerts.staff[0].name}: {alerts.staff[0].detail}). Review →
            </Link>
          )}
          {low.length > 0 && (
            <Link href="/inventory" className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 hover:bg-amber-100">
              <Package className="size-4" /> Low stock: {low.slice(0, 4).map((l) => l.name).join(", ")}
              {low.length > 4 ? ` +${low.length - 4} more` : ""}. See reorder suggestions →
            </Link>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {sales ? (
          <StatCard label="Net sales" value={formatINR(t.net)} icon={IndianRupee} tone={delta != null && delta < -10 ? "bad" : "good"} sub={delta == null ? "incl. GST" : `${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)}% vs last week, same time`} testId="kpi-sales" />
        ) : (
          <StatCard label="Bills settled" value={t.bills} icon={ReceiptText} />
        )}
        <StatCard label="Bills" value={t.bills} sub={sales ? `avg ${formatINR(t.avgBill)}` : undefined} icon={ReceiptText} />
        <StatCard label="Tables in use" value={`${busy} / ${floor.tables.length}`} sub={`${t.covers} covers served today`} icon={Users} href="/floor" />
        <StatCard label="Kitchen queue" value={openKots[0]?.n ?? 0} sub={`${pending} online/QR waiting`} icon={ChefHat} tone={pending ? "warn" : "default"} href={pending ? "/online" : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Sales by hour" description="Bars: today. The number under each hour is last week's same hour." className="lg:col-span-2">
          <BarChart ariaLabel="Sales by hour today" data={H.map((h) => ({ label: `${h}:00`, value: (hours.find((x) => x.hour === h)?.net ?? 0) / 100 }))} format={(v) => formatINRCompact(v * 100)} />
          <div className="mt-2 grid grid-cols-7 gap-1 text-[10px] text-muted-foreground sm:grid-cols-14">
            {H.map((h) => (
              <span key={h} className="text-center">
                {h}h {sales ? formatINRCompact(hoursLw.find((x) => x.hour === h)?.net ?? 0) : ""}
              </span>
            ))}
          </div>
        </Section>
        <Section title="Channels today">
          <ul className="space-y-2 text-sm">
            {[...channels.values()].map((c) => (
              <li key={c.label} className="flex justify-between">
                <span className="flex items-center gap-2 capitalize">
                  {c.online ? <ShoppingBag className="size-4" /> : <UtensilsCrossed className="size-4" />}
                  {c.label}
                </span>
                <span className="tabular">
                  {c.orders} · {sales ? formatINR(c.net) : ""}
                </span>
              </li>
            ))}
            {!chan.length && <li className="text-muted-foreground">No settled bills yet today.</li>}
          </ul>
        </Section>
      </div>
      <Section title="Top items today" actions={sales ? <Link className="text-xs underline" href="/reports">All reports</Link> : null}>
        <div className="grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
          {top.slice(0, 10).map((i, k) => (
            <p key={i.itemId} className="flex justify-between border-b border-dashed py-1">
              <span>
                {k + 1}. {i.name}
              </span>
              <span className="tabular">
                {i.qty} sold{sales ? ` · ${formatINR(i.revenue)}` : ""}
              </span>
            </p>
          ))}
          {!top.length && <p className="text-muted-foreground">Nothing sold yet today.</p>}
        </div>
      </Section>
    </div>
  );
}
