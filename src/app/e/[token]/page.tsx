import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { reviews } from "@/db/schema";
import { verifyBillToken } from "@/lib/sign";
import { BillTicket, loadBillDoc } from "@/components/bill-ticket";
import { FeedbackForm } from "./feedback-form";

export const metadata: Metadata = { title: "Your bill" };
export const dynamic = "force-dynamic";

/** Guest e-bill (link sent on WhatsApp): the bill plus a one-time feedback form. */
export default async function EBill({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = verifyBillToken(decodeURIComponent(token));
  if (!id) notFound();
  const db = await getDb();
  const doc = await loadBillDoc(db, id);
  if (!doc || doc.b.status === "void") notFound();
  const [fb] = await db.select({ id: reviews.id }).from(reviews).where(eq(reviews.billId, id)).limit(1);
  return (
    <div className="min-h-screen bg-stone-100 px-3 py-6" style={{ ["--brand" as string]: doc.cfg.brand.primaryColor }}>
      <div className="mx-auto grid max-w-sm gap-4">
        <div className="flex justify-center">
          <BillTicket doc={doc} width={80} />
        </div>
        {doc.b.status === "settled" && <FeedbackForm token={decodeURIComponent(token)} done={Boolean(fb)} brand={doc.cfg.brand.name} />}
      </div>
    </div>
  );
}
