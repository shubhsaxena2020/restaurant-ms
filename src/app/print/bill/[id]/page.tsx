import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import QRCode from "qrcode";
import { getDb } from "@/db";
import { billItems, bills, customers, orders, outlets, payments, tables } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { billTitle, taxModeNote } from "@/lib/billing-math";
import { formatINR, pct, rupeesInWords } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { fmtDateTime } from "@/lib/time";
import { upiLink } from "@/lib/upi";
import { AutoPrint } from "@/components/auto-print";
import { MODE_LABEL, ORDER_TYPE_LABEL } from "@/components/kit";

export const metadata: Metadata = { title: "Bill" };

function L({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${bold ? "text-[13px] font-bold" : ""}`}>
      <span>{k}</span>
      <span className="tabular">{v}</span>
    </div>
  );
}

const money = (p: number) => formatINR(p, { decimals: "always" }).replace("₹", "");

/** Thermal bill (80 mm default, ?w=58 for 58 mm): GSTIN, FSSAI, HSN/SAC, tax split, UPI QR for the balance. */
export default async function PrintBill({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ w?: string }> }) {
  const user = await requirePage("bills.print");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [row] = await db.select({ b: bills, o: orders, outlet: outlets, table: tables.name }).from(bills).innerJoin(orders, eq(orders.id, bills.orderId)).innerJoin(outlets, eq(outlets.id, bills.outletId)).leftJoin(tables, eq(tables.id, orders.tableId)).where(eq(bills.id, id)).limit(1);
  if (!row || (user.role !== "owner" && user.outletId && user.outletId !== row.b.outletId)) notFound();
  const [items, pays, cfg, cust] = await Promise.all([
    db.select().from(billItems).where(eq(billItems.billId, id)),
    db.select().from(payments).where(eq(payments.billId, id)),
    getSettings(db, ["brand", "billing"]),
    row.b.customerId ? db.select().from(customers).where(eq(customers.id, row.b.customerId)).limit(1) : Promise.resolve([]),
  ]);
  const { b, o, outlet } = row;
  const due = b.total - b.paid;
  const link = due > 0 ? upiLink({ vpa: outlet.upiId || cfg.billing.upiId, payee: cfg.billing.upiPayeeName, amountPaise: due, note: `Bill ${b.number}` }) : null;
  const qr = link ? await QRCode.toDataURL(link, { margin: 0, width: 160 }) : null;
  const w = sp.w === "58" ? 58 : 80;
  return (
    <div className="ticket-page flex justify-center bg-stone-200 py-6 print:bg-white print:py-0">
      <AutoPrint billId={b.id} />
      <article className={`ticket ticket-${w} bg-white p-3 text-[11px] leading-snug shadow print:shadow-none`} data-testid="printed-bill">
        <header className="text-center">
          <p className="text-[14px] font-bold">{cfg.brand.name}</p>
          <p>{cfg.brand.legalName}</p>
          <p>{outlet.name}: {outlet.address}</p>
          {outlet.phone && <p>Ph: {outlet.phone}</p>}
          {b.taxMode === "gst" && <p>GSTIN: {outlet.gstin}</p>}
          <p>FSSAI Lic. No. {outlet.fssai}</p>
          <p className="mt-1 border-y border-dashed border-black py-0.5 font-bold uppercase">{billTitle(b.taxMode)}</p>
        </header>
        <div className="mt-1">
          <L k={`Bill: ${b.number}`} v={b.splitLabel ? `Split ${b.splitLabel}` : ""} />
          <L k={fmtDateTime(b.createdAt)} v={o.tableId ? `Table ${row.table}` : `${ORDER_TYPE_LABEL[o.type]} #${o.number}`} />
          {o.guests > 0 && <L k={`Covers: ${o.guests}`} v={o.source === "swiggy" || o.source === "zomato" ? o.source.toUpperCase() : ""} />}
          {cust[0] && <p>Guest: {cust[0].name || "—"} ({cust[0].phone.slice(0, 2)}xxxxxx{cust[0].phone.slice(-2)})</p>}
          {b.customerGstin && <p>Guest GSTIN: {b.customerGstin}</p>}
          {o.deliveryAddress && <p>Deliver to: {o.deliveryAddress}</p>}
        </div>
        <table className="mt-1 w-full border-y border-dashed border-black">
          <thead>
            <tr className="text-left">
              <th className="py-0.5">Item</th>
              <th className="text-right">Qty</th>
              <th className="text-right">Rate</th>
              <th className="text-right">Amt</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id} className="align-top">
                <td className="pr-1">{i.name}</td>
                <td className="text-right">{i.qty}</td>
                <td className="text-right">{money(i.unitPrice)}</td>
                <td className="text-right">{i.amount ? money(i.amount) : "NC"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-1 grid gap-0.5">
          <L k="Sub total" v={money(b.subtotal)} />
          {b.discount > 0 && <L k={`Discount (${b.discountReason})`} v={`-${money(b.discount)}`} />}
          {b.loyaltyValue > 0 && <L k={`Loyalty (${b.loyaltyPoints} pts)`} v={`-${money(b.loyaltyValue)}`} />}
          {b.packing > 0 && <L k="Packing charges" v={money(b.packing)} />}
          {b.delivery > 0 && <L k="Delivery charges" v={money(b.delivery)} />}
          {b.taxMode === "gst" && <L k="Taxable value" v={money(b.taxable)} />}
          {b.taxes.map((t) => (
            <L key={`${t.label}${t.rateBp}`} k={`${t.label} @ ${pct(t.rateBp)}`} v={money(t.amount)} />
          ))}
          {b.serviceCharge > 0 && <L k="Service charge (voluntary)" v={money(b.serviceCharge)} />}
          {b.roundOff !== 0 && <L k="Round off" v={money(b.roundOff)} />}
          <div className="border-t border-dashed border-black pt-0.5">
            <L k="GRAND TOTAL" v={`₹${money(b.total)}`} bold />
          </div>
          <p className="text-[10px]">({rupeesInWords(b.total)})</p>
          {b.taxMode === "gst" && <p className="text-[10px]">SAC 996331 · Restaurant service · Prices exclusive of GST</p>}
          {taxModeNote(b.taxMode) && <p className="text-[10px] font-semibold">{taxModeNote(b.taxMode)}</p>}
          {pays.length > 0 && (
            <div className="mt-1 border-t border-dashed border-black pt-0.5">
              {pays.map((p) => (
                <L key={p.id} k={`${p.kind === "refund" ? "Refund " : "Paid "}${MODE_LABEL[p.mode]}`} v={money(p.amount)} />
              ))}
            </div>
          )}
          {b.status === "void" && <p className="mt-1 text-center text-[13px] font-bold">*** CANCELLED: {b.voidReason} ***</p>}
        </div>
        {qr && (
          <div className="mt-2 flex flex-col items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="UPI QR" className="size-28" />
            <p>Scan to pay ₹{money(due)} by UPI</p>
          </div>
        )}
        <footer className="mt-2 border-t border-dashed border-black pt-1 text-center">
          <p>{cfg.billing.billFooter}</p>
          {b.printedCount > 1 && <p className="font-bold">DUPLICATE COPY ({b.printedCount})</p>}
        </footer>
      </article>
    </div>
  );
}
