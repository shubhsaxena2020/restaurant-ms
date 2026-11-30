import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getUser } from "@/lib/auth";
import { scopeOutlet } from "@/lib/outlet";
import { can } from "@/lib/permissions";
import * as st from "@/server/stats";
import { csvCell } from "@/lib/csv";

export const dynamic = "force-dynamic";

const rupees = (p: number) => (p / 100).toFixed(2);

export async function GET(req: Request) {
  const u = await getUser();
  if (!u || !can(u.role, "reports.view")) return new Response("Forbidden", { status: 403 });
  const p = new URL(req.url).searchParams;
  const d = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(p.get(k) ?? "") ? p.get(k)! : null);
  const from = d("from");
  const to = d("to");
  if (!from || !to) return new Response("from/to required", { status: 400 });
  const db = await getDb();
  const scope = { from, to, outletId: await scopeOutlet(u) };
  const r = p.get("r") ?? "";
  let rows: (string | number)[][] = [];
  if (r === "daily") rows = [["Business date", "Bills", "Net sales"], ...(await st.salesByDay(db, scope)).map((x) => [x.date, x.bills, rupees(x.net)])];
  else if (r === "items") rows = [["Item", "Category", "Qty", "Revenue", "Recipe cost"], ...(await st.itemSales(db, scope)).map((x) => [x.name, x.category, x.qty, rupees(x.revenue), rupees(x.cost)])];
  else if (r === "categories") rows = [["Category", "Qty", "Revenue", "Recipe cost"], ...(await st.byCategory(db, scope)).map((x) => [x.category, x.qty, rupees(x.revenue), rupees(x.cost)])];
  else if (r === "wastage") rows = [["Ingredient", "Reason", "Qty", "Unit", "Value"], ...(await st.wastage(db, scope)).map((x) => [x.name, x.reason, x.qty, x.unit, rupees(x.value)])];
  else if (r === "staff") rows = [["Captain", "Orders", "Covers", "Sales", "Cancelled after KOT", "Cancelled value"], ...(await st.staffPerformance(db, scope)).map((x) => [x.name, x.orders, x.covers, rupees(x.sales), x.cancels, rupees(x.cancelValue)])];
  else if (r === "gst")
    rows = [["Type", "Bills", "Taxable value", "Tax component", "Amount"], ...(await st.gstSummary(db, scope)).flatMap((g) => (g.components.length ? g.components.map((c) => [g.mode, g.bills, rupees(g.taxable), c.label, rupees(c.amount)]) : [[g.mode, g.bills, rupees(g.taxable), "", "0.00"]]))];
  else if (r === "register")
    rows = [
      ["Date", "Bill no", "Outlet", "Type", "Source", "Customer GSTIN", "Status", "Tax mode", "Items", "Discount", "Packing/delivery", "Taxable value", "CGST", "SGST", "Round off", "Invoice total", "Payments"],
      ...(await st.salesRegister(db, scope)).map((x) => [x.date, x.number, x.outlet, x.type, x.source, x.gstin, x.status, x.taxMode === "eco_9_5" ? "9(5) e-commerce" : x.taxMode, rupees(x.subtotal), rupees(x.discount), rupees(x.charges), rupees(x.taxable), rupees(x.cgst), rupees(x.sgst), rupees(x.roundOff), rupees(x.total), x.modes]),
    ];
  else return new Response("Unknown report", { status: 400 });
  await audit(db, { userId: u.id, userName: u.name, action: "report.export", details: { report: r, from, to } });
  const body = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  return new Response("﻿" + body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${r}-${from}-to-${to}.csv"`, "cache-control": "no-store" } });
}
