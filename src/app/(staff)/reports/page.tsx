import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { scopeOutlet } from "@/lib/outlet";
import { getSetting } from "@/lib/settings";
import { addDays, businessDate, fmtDate } from "@/lib/time";
import { formatINR, formatINRCompact } from "@/lib/money";
import { BarChart, Heatmap } from "@/components/charts";
import { MODE_LABEL, PageHeader, Section, StatCard } from "@/components/kit";
import { Button } from "@/components/ui/button";
import * as st from "@/server/stats";

export const metadata: Metadata = { title: "Reports" };

const pctOf = (a: number, b: number) => (b ? `${((a * 100) / b).toFixed(1)}%` : "—");

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await requirePage("reports.view");
  const db = await getDb();
  const [ops, outletId, sp] = await Promise.all([getSetting(db, "ops"), scopeOutlet(user), searchParams]);
  const today = businessDate(new Date(), ops.dayCutoffHour);
  const valid = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  const to = valid(sp.to) ?? today;
  const from = valid(sp.from) ?? addDays(to, -29);
  const scope = { from, to, outletId };
  const [sum, days, heat, items, modes, chan, waste, staff, gst, recon, cons, leak] = await Promise.all([
    st.salesSummary(db, scope),
    st.salesByDay(db, scope),
    st.hourHeatmap(db, scope),
    st.itemSales(db, scope),
    st.byMode(db, scope),
    st.byChannel(db, scope),
    st.wastage(db, scope),
    st.staffPerformance(db, scope),
    st.gstSummary(db, scope),
    st.aggregatorRecon(db, scope),
    st.consumptionValue(db, scope),
    st.leakage(db, scope),
  ]);
  const cats = await st.byCategory(db, scope, items);
  const foodRev = items.reduce((s, i) => s + i.revenue, 0);
  const foodCost = items.reduce((s, i) => s + i.cost, 0);
  const wasteTotal = waste.reduce((s, w) => s + w.value, 0);
  const actualCost = (cons.sale ?? 0) + (cons.reversal ?? 0) + (cons.wastage ?? 0) + (cons.count ?? 0);
  const csv = (r: string) => `/api/reports/csv?r=${r}&from=${from}&to=${to}`;
  const presets: [string, string, string][] = [
    ["Today", today, today],
    ["Last 7 days", addDays(today, -6), today],
    ["Last 30 days", addDays(today, -29), today],
    ["Last 60 days", addDays(today, -59), today],
  ];
  return (
    <div className="grid gap-5">
      <PageHeader
        title="Reports"
        description={`${fmtDate(from)} – ${fmtDate(to)} · ${outletId ? "selected outlet" : "all outlets"} (switch outlet in the top bar)`}
        actions={
          <form className="flex flex-wrap items-center gap-2" method="get">
            {presets.map(([l, f, t]) => (
              <Link key={l} href={`/reports?from=${f}&to=${t}`} className="rounded-full border bg-white px-3 py-1 text-xs hover:bg-stone-50">
                {l}
              </Link>
            ))}
            <input type="date" name="from" defaultValue={from} className="h-8 rounded-lg border px-2 text-sm" aria-label="From" />
            <input type="date" name="to" defaultValue={to} className="h-8 rounded-lg border px-2 text-sm" aria-label="To" />
            <Button size="sm" type="submit">
              Apply
            </Button>
          </form>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Net sales" value={formatINRCompact(sum.net)} sub={`${sum.bills} bills`} testId="rep-net" />
        <StatCard label="Average bill" value={formatINR(sum.avgBill)} sub={`${formatINR(sum.perCover)} per cover`} />
        <StatCard label="Food cost (recipe)" value={pctOf(foodCost, foodRev)} sub={`actual ${pctOf(actualCost, foodRev)} incl. wastage & counts`} tone={foodRev && foodCost / foodRev > 0.35 ? "warn" : "good"} />
        <StatCard label="Discounts" value={formatINRCompact(sum.discounts)} sub={pctOf(sum.discounts, sum.gross) + " of gross"} />
        <StatCard label="Wastage" value={formatINRCompact(wasteTotal)} sub={pctOf(wasteTotal, foodRev) + " of food sales"} tone={wasteTotal / Math.max(1, foodRev) > 0.03 ? "warn" : "default"} />
      </div>
      <Section title="Daily sales" actions={<CsvLink href={csv("daily")} />}>
        <BarChart ariaLabel="Net sales per day" data={days.map((d) => ({ label: d.date.slice(5), value: d.net / 100 }))} format={(v) => formatINRCompact(v * 100)} />
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Busy hours" description="Average settled orders per weekday and hour (IST)">
          <Heatmap grid={heat} fromHour={10} toHour={23} />
        </Section>
        <Section title="Channels & payment modes">
          <div className="grid gap-4 sm:grid-cols-2">
            <ul className="space-y-1 text-sm">
              {chan.map((c) => (
                <li key={c.type + c.source} className="flex justify-between">
                  <span className="capitalize">{c.type === "online" ? c.source : `${c.type.replace("_", "-")} (${c.source})`}</span>
                  <span className="tabular">{formatINRCompact(c.net)}</span>
                </li>
              ))}
            </ul>
            <ul className="space-y-1 text-sm">
              {Object.entries(modes).map(([m, v]) => (
                <li key={m} className="flex justify-between">
                  <span>{MODE_LABEL[m] ?? m}</span>
                  <span className="tabular">{formatINRCompact(v)}</span>
                </li>
              ))}
            </ul>
          </div>
        </Section>
      </div>
      <Section title="Sales by category" actions={<CsvLink href={csv("categories")} />} bodyClassName="p-0">
        <Table head={["Category", "Qty", "Revenue", "Recipe cost", "Food cost %"]} rows={cats.map((c) => [c.category, c.qty, formatINR(c.revenue), formatINR(c.cost), pctOf(c.cost, c.revenue)])} />
      </Section>
      <Section title="Sales by item" description="Revenue excludes complimentary items; cost from current recipes and ingredient prices." actions={<CsvLink href={csv("items")} />} bodyClassName="p-0">
        <Table head={["Item", "Category", "Qty", "Revenue", "Food cost %"]} rows={items.slice(0, 40).map((i) => [i.name, i.category, i.qty, formatINR(i.revenue), pctOf(i.cost, i.revenue)])} />
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="GST summary" description="For your CA: GSTR-1/3B. 9(5) supplies are reported separately; the platform pays their GST." actions={<><CsvLink href={csv("gst")} /><Button asChild size="xs" variant="outline"><a href={csv("register")} data-testid="register-csv"><Download /> Bill-wise register</a></Button></>}>
          {gst.map((g) => (
            <div key={g.mode} className="mb-3 text-sm">
              <p className="font-semibold">{g.mode === "eco_9_5" ? "Through Swiggy/Zomato (u/s 9(5))" : g.mode === "gst" ? "Taxable restaurant supplies" : g.mode}</p>
              <p className="flex justify-between">
                <span>{g.bills} bills · taxable value</span>
                <span className="tabular">{formatINR(g.taxable)}</span>
              </p>
              {g.components.map((c) => (
                <p key={c.label} className="flex justify-between text-muted-foreground">
                  <span>{c.label}</span>
                  <span className="tabular">{formatINR(c.amount)}</span>
                </p>
              ))}
            </div>
          ))}
        </Section>
        <Section title="Aggregator reconciliation" description="Expected payout = item total − estimated commission (set the % per platform in Settings). Match with the weekly payout statement.">
          <Table head={["Platform", "Status", "Orders", "Items", "Est. commission", "Net"]} rows={recon.map((r) => [r.platform, r.status.replace("_", " "), r.orders, formatINR(r.items), formatINR(r.fee), formatINR(r.items - r.fee)])} />
        </Section>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Wastage" actions={<CsvLink href={csv("wastage")} />} bodyClassName="p-0">
          <Table head={["Ingredient", "Reason", "Qty", "Value"]} rows={waste.slice(0, 25).map((w) => [w.name, w.reason, `${w.qty.toFixed(2)} ${w.unit}`, formatINR(w.value)])} />
        </Section>
        <Section title="Captains" actions={<CsvLink href={csv("staff")} />} bodyClassName="p-0">
          <Table head={["Captain", "Orders", "Covers", "Sales", "Cancelled after KOT"]} rows={staff.map((s) => [s.name, s.orders, s.covers, formatINR(s.sales), `${s.cancels} (${formatINR(s.cancelValue)})`])} />
        </Section>
      </div>
      <Section title="Leakage: voids, big discounts, complimentary, reopened/reprinted bills" bodyClassName="p-0">
        <div className="grid gap-0 lg:grid-cols-2">
          <Table head={["Void bill", "Total", "Reason", "By"]} rows={leak.voids.slice(0, 10).map((r) => [String(r.number), formatINR(Number(r.total)), String(r.void_reason), String(r.by ?? "")])} />
          <Table head={["Discounted bill", "Discount", "Reason", "By"]} rows={leak.discounts.slice(0, 10).map((r) => [String(r.number), formatINR(Number(r.discount)), String(r.discount_reason), String(r.by ?? "")])} />
          <Table head={["Complimentary item", "Qty", "Value", "Reason"]} rows={leak.ncs.slice(0, 10).map((r) => [String(r.name), String(r.qty), formatINR(Number(r.value)), String(r.nc_reason)])} />
          <Table head={["Bill", "Reopened", "Prints", "Total"]} rows={leak.reopen.slice(0, 10).map((r) => [String(r.number), String(r.modified_count), String(r.printed_count), formatINR(Number(r.total))])} />
        </div>
      </Section>
    </div>
  );
}

function CsvLink({ href }: { href: string }) {
  return (
    <Button asChild size="xs" variant="outline">
      <a href={href}>
        <Download /> CSV
      </a>
    </Button>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto" tabIndex={0}>
      <table className="w-full text-sm">
        <thead className="bg-stone-50 text-left text-xs text-muted-foreground">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className="px-3 py-1.5 tabular">
                  {c}
                </td>
              ))}
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td className="px-3 py-4 text-muted-foreground" colSpan={head.length}>
                No data
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
