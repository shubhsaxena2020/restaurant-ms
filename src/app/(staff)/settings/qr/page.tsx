import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import QRCode from "qrcode";
import { getDb } from "@/db";
import { outlets, tables } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { tableToken } from "@/lib/sign";
import { PageHeader } from "@/components/kit";
import { PrintButton } from "@/components/print-button";

export const metadata: Metadata = { title: "Table QR stickers" };

/** Printable A4 sheet: one signed QR per table (guests can only order to the table they sit at). */
export default async function QrStickers({ searchParams }: { searchParams: Promise<{ outlet?: string }> }) {
  const user = await requirePage("settings.ops");
  const { outlet } = await searchParams;
  if (!outlet || !/^[0-9a-f-]{36}$/.test(outlet)) notFound();
  if (user.role !== "owner" && user.outletId && user.outletId !== outlet) notFound();
  const db = await getDb();
  const [[o], list, brand] = await Promise.all([db.select().from(outlets).where(eq(outlets.id, outlet)).limit(1), db.select().from(tables).where(and(eq(tables.outletId, outlet), eq(tables.active, true))).orderBy(asc(tables.sort)), getSetting(db, "brand")]);
  if (!o) notFound();
  const h = await headers();
  const base = process.env.PUBLIC_URL || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const codes = await Promise.all(list.map(async (t) => ({ t, url: `${base}/q/${tableToken(t.id)}`, img: await QRCode.toDataURL(`${base}/q/${tableToken(t.id)}`, { margin: 1, width: 360 }) })));
  return (
    <div>
      <div className="no-print">
        <PageHeader title={`QR stickers · ${o.name}`} description="Print, cut and stick one on each table. Each code works only for its own table." actions={<PrintButton />} back={{ href: "/settings?tab=floor", label: "Floors & tables" }} />
      </div>
      <div className="grid grid-cols-2 gap-4 bg-white md:grid-cols-3 print:grid-cols-3">
        {codes.map(({ t, url, img }) => (
          <div key={t.id} className="flex break-inside-avoid flex-col items-center rounded-xl border-2 border-dashed p-4 text-center" data-testid="qr-sticker">
            <p className="text-sm font-semibold">{brand.name}</p>
            <p className="text-2xl font-bold">Table {t.name}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img} alt={`QR for table ${t.name}`} className="my-2 size-40" />
            <p className="text-xs">Scan to see the menu, order, or call a waiter</p>
            <p className="mt-1 text-[9px] text-muted-foreground">FSSAI {o.fssai}</p>
            <a href={url} className="no-print mt-1 text-[10px] break-all text-sky-700 underline" target="_blank" rel="noreferrer">
              open
            </a>
          </div>
        ))}
      </div>
    </div>
  );
}
