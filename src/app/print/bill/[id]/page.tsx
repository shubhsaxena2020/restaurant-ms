import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { AutoPrint } from "@/components/auto-print";
import { BillTicket, loadBillDoc } from "@/components/bill-ticket";

export const metadata: Metadata = { title: "Bill" };

/** Thermal bill (80 mm default, ?w=58 for 58 mm). */
export default async function PrintBill({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ w?: string }> }) {
  const user = await requirePage("bills.print");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const doc = await loadBillDoc(await getDb(), id);
  if (!doc || (user.role !== "owner" && user.outletId && user.outletId !== doc.b.outletId)) notFound();
  return (
    <div className="ticket-page flex justify-center bg-stone-200 py-6 print:bg-white print:py-0">
      <AutoPrint billId={doc.b.id} />
      <BillTicket doc={doc} width={sp.w === "58" ? 58 : 80} />
    </div>
  );
}
