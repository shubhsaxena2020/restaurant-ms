import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { outlets, stations } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { getSetting } from "@/lib/settings";
import { KdsBoard } from "@/components/kds/kds-board";

export const metadata: Metadata = { title: "Kitchen display" };

export default async function KdsPage() {
  const user = await requirePage("kds.view");
  const db = await getDb();
  const outletId = await opOutlet(db, user);
  const [st, ops, [o]] = await Promise.all([
    db.select().from(stations).where(and(eq(stations.outletId, outletId), eq(stations.active, true))).orderBy(asc(stations.code)),
    getSetting(db, "ops"),
    db.select({ name: outlets.name }).from(outlets).where(eq(outlets.id, outletId)).limit(1),
  ]);
  return <KdsBoard stations={st.map((s) => ({ code: s.code, name: s.name }))} warnMin={ops.kdsWarnMin} lateMin={ops.kdsLateMin} outletName={o?.name ?? ""} userName={user.name} backOffice={user.role !== "kitchen"} />;
}
