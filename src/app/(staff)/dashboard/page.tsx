import type { Metadata } from "next";
import Link from "next/link";
import { ChefHat, IndianRupee, ReceiptText, Users } from "lucide-react";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { kots, outlets } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opOutlet, scopeOutlet } from "@/lib/outlet";
import { can } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";
import { addDays, businessDate, daysBetween, fmtDate, istHour } from "@/lib/time";
import { formatINR, formatINRCompact } from "@/lib/money";
import { ActionBar, AttentionList, DCard, Fold, KpiCard, QuickLinks, secondaryBtn, SectionTitle, StakeLink, TrendChart, type AttentionRow } from "@/components/dashboard-kit";
import { ctaStake, quickActionsFor } from "@/lib/quick-actions";
import { anomaliesView } from "@/server/ai";
import { stockList } from "@/server/inventory";
import { byChannel, itemSales, salesByDay, salesByHour, salesSummary } from "@/server/stats";
import { loadFloor, pendingOnlineCount } from "@/server/views";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const user = await requirePage("dashboard.view");
  const db = await getDb();
  const [ops, scoped, op] = await Promise.all([getSetting(db, "ops"), scopeOutlet(user), opOutlet(db, user)]);
  const today = businessDate(new Date(), ops.dayCutoffHour);
  const lastWeek = addDays(today, -7);
  const sales = can(user.role, "dashboard.sales");
  const [t, hoursLw, top, chan, floor, pending, stock, openKots, alerts, fssai, daily] = await Promise.all([
    salesSummary(db, { from: today, to: today, outletId: scoped }),
    salesByHour(db, { from: lastWeek, to: lastWeek, outletId: scoped }),
    itemSales(db, { from: today, to: today, outletId: scoped }),
    byChannel(db, { from: today, to: today, outletId: scoped }),
    loadFloor(db, op),
    pendingOnlineCount(db, op),
    stockList(db, op),
    db.select({ n: sql<number>`count(*)::int` }).from(kots).where(and(eq(kots.outletId, op), inArray(kots.status, ["new", "preparing"]))),
    sales ? anomaliesView(db, { from: addDays(today, -30), to: today, outletId: scoped }) : Promise.resolve(null),
    db.select().from(outlets).where(and(eq(outlets.active, true), lte(outlets.fssaiExpiry, addDays(today, 60)))),
    salesByDay(db, { from: addDays(today, -13), to: today, outletId: scoped }),
  ]);
  const low = stock.filter((s) => s.low);
  const busy = floor.tables.filter((x) => x.orderId).length;
  // Compare with last week's same weekday up to the same hour (today is still in progress).
  // Hours are ordered from the day cut-off, so 1 am counts as the end of the day, not its start.
  const dayHour = (h: number) => (h - ops.dayCutoffHour + 24) % 24;
  const nowHour = dayHour(istHour(new Date()));
  const lwSoFar = hoursLw.filter((x) => dayHour(x.hour) <= nowHour).reduce((s, x) => s + x.net, 0);
  const change = lwSoFar ? Math.round(((t.net - lwSoFar) * 100) / lwSoFar) : null;
  // Over double means last week had barely started by this hour: the percentage says nothing.
  const delta = change != null && change <= 100 ? change : null;
  const channels = new Map<string, { label: string; orders: number; net: number; online: boolean }>();
  for (const c of chan) {
    const label = c.type === "online" ? c.source : c.type.replace("_", "-");
    const cur = channels.get(label) ?? { label, orders: 0, net: 0, online: c.type === "online" };
    cur.orders += c.orders;
    cur.net += c.net;
    channels.set(label, cur);
  }
  const byDate = new Map(daily.map((d) => [d.date, d]));
  const points = Array.from({ length: 14 }, (_, i) => {
    const d = addDays(today, i - 13);
    const row = byDate.get(d);
    return { x: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(d + "T00:00:00Z")), y: sales ? (row?.net ?? 0) / 100 : (row?.bills ?? 0) };
  });
  const actions = quickActionsFor(user.role);
  const primary = actions[0];
  const secondaryActions = actions.filter((a) => a !== primary && ["floor", "online", "day-close"].includes(a.id));
  const attention: AttentionRow[] = [
    ...fssai.map((o) => ({ key: `fssai-${o.id}`, label: `FSSAI licence of ${o.name} expires ${fmtDate(o.fssaiExpiry)}`, meta: `${daysBetween(today, o.fssaiExpiry!)} days`, bad: daysBetween(today, o.fssaiExpiry!) <= 14, href: can(user.role, "settings.ops") ? "/settings" : "/dashboard" })),
    ...(pending ? [{ key: "online", label: `${pending} online/QR order${pending > 1 ? "s" : ""} waiting`, meta: "Online", bad: true, href: "/online" }] : []),
    ...(alerts && alerts.staff.length > 0 ? [{ key: "anom", label: `${alerts.staff.length} unusual void/discount pattern${alerts.staff.length > 1 ? "s" : ""} · ${alerts.staff[0].name}`, meta: "Last 30 days", href: "/ai#anomalies" }] : []),
    ...low.slice(0, 4).map((l) => ({ key: `low-${l.name}`, label: `Low stock · ${l.name}`, meta: "Inventory", bad: true, href: "/inventory" })),
    ...(low.length > 4 ? [{ key: "low-more", label: `${low.length - 4} more items low`, meta: "Inventory", href: "/inventory" }] : []),
  ];
  const links = [
    { href: "/floor", label: "Floor & tables", show: can(user.role, "floor.view") },
    { href: "/orders", label: "Orders & bills", show: can(user.role, "orders.view") },
    { href: "/menu", label: "Menu", show: can(user.role, "menu.view") },
    { href: "/inventory", label: "Inventory", show: can(user.role, "inventory.view") },
    { href: "/customers", label: "Customers", show: can(user.role, "customers.view") },
    { href: "/reports", label: "Reports", show: can(user.role, "reports.view") },
  ].filter((l) => l.show);
  return (
    <div className="grid gap-4">
      <ActionBar
        title="Today"
        subtitle={`Business day ${fmtDate(today)}`}
        secondary={secondaryActions.map((a) => (
          <Link key={a.id} href={a.href} prefetch={false} className={secondaryBtn}>{a.label}</Link>
        ))}
        primary={primary && <StakeLink id={primary.id} href={primary.href} label={primary.label} stake={ctaStake(primary.id, { tablesFree: floor.tables.filter((x) => x.status === "free").length, tablesTotal: floor.tables.length })} />}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {sales ? (
          <KpiCard label="Net sales" value={formatINR(t.net)} icon={IndianRupee} tone={delta != null && delta < -10 ? "bad" : delta != null && delta >= 0 ? "good" : "muted"} context={delta == null ? "incl. GST" : `${delta >= 0 ? "+" : "-"}${Math.abs(delta)}% vs last week, same time`} testId="kpi-sales" />
        ) : (
          <KpiCard label="Bills settled" value={t.bills} icon={ReceiptText} context="Today" />
        )}
        {sales && <KpiCard label="Bills" value={t.bills} icon={ReceiptText} context={`avg ${formatINR(t.avgBill)}`} />}
        <KpiCard label="Tables in use" value={`${busy} / ${floor.tables.length}`} icon={Users} context={`${t.covers} covers served today`} href="/floor" />
        <KpiCard label="Kitchen queue" value={openKots[0]?.n ?? 0} icon={ChefHat} context={`${pending} online/QR waiting`} tone={pending ? "warn" : "muted"} href={pending ? "/online" : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-5">
        <DCard className="lg:col-span-3">
          <SectionTitle meta="Last 14 days">{sales ? "Net sales" : "Bills settled"}</SectionTitle>
          <TrendChart points={points} label={sales ? "Net sales per day" : "Bills per day"} format={sales ? (v) => formatINRCompact(v * 100) : undefined} />
        </DCard>
        <DCard className="lg:col-span-2">
          <SectionTitle meta={attention.length ? `${attention.length} open` : undefined}>Needs attention</SectionTitle>
          <AttentionList rows={attention} />
        </DCard>
      </div>
      <QuickLinks links={links} />
      <div className="grid gap-2">
        <Fold title="Channels today" summary={chan.length ? `${[...channels.values()].reduce((s, c) => s + c.orders, 0)} orders across ${channels.size} channel${channels.size > 1 ? "s" : ""}` : "no settled bills yet"}>
          <ul className="divide-y divide-stone-100 text-[13px]">
            {[...channels.values()].map((c) => (
              <li key={c.label} className="flex justify-between py-2">
                <span className="capitalize">{c.label}</span>
                <span className="tabular-nums text-stone-600">{c.orders}{sales ? ` · ${formatINR(c.net)}` : ""}</span>
              </li>
            ))}
            {!chan.length && <li className="py-3 text-stone-600">No settled bills yet today.</li>}
          </ul>
        </Fold>
        <Fold title="Top items today" summary={top.length ? `${top.length} item${top.length > 1 ? "s" : ""} sold` : "nothing sold yet"}>
          <ul className="divide-y divide-stone-100 text-[13px]">
            {top.slice(0, 10).map((i, k) => (
              <li key={i.itemId} className="flex justify-between py-2">
                <span>{k + 1}. {i.name}</span>
                <span className="tabular-nums text-stone-600">{i.qty} sold{sales ? ` · ${formatINR(i.revenue)}` : ""}</span>
              </li>
            ))}
            {!top.length && <li className="py-3 text-stone-600">Nothing sold yet today.</li>}
          </ul>
        </Fold>
      </div>
    </div>
  );
}
