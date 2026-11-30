import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { formatINR } from "@/lib/money";
import { PageHeader, StatCard } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { TablesBoard } from "@/components/captain/captain-tables";
import { loadFloor } from "@/server/views";

export const metadata: Metadata = { title: "Floor" };

export default async function FloorPage() {
  const user = await requirePage("floor.view");
  const db = await getDb();
  const floor = await loadFloor(db, await opOutlet(db, user));
  const t = floor.tables;
  const occupied = t.filter((x) => x.status === "occupied" || x.status === "billed");
  const covers = occupied.reduce((s, x) => s + x.guests, 0);
  const seats = t.reduce((s, x) => s + x.seats, 0);
  return (
    <div className="grid gap-4">
      <PageHeader
        title="Floor & tables"
        description="Live status, refreshed every few seconds. Tap a table to open or continue its order."
        actions={
          <Button asChild variant="outline">
            <Link href="/reservations">Reservations & waitlist</Link>
          </Button>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Tables in use" value={`${occupied.length} / ${t.length}`} />
        <StatCard label="Guests seated" value={`${covers} / ${seats}`} sub="covers / seats" />
        <StatCard label="Running value" value={formatINR(occupied.reduce((s, x) => s + x.amount, 0))} sub="before tax" />
        <StatCard label="Counter orders" value={floor.counterOrders} sub="takeaway, delivery, online" />
      </div>
      <TablesBoard floors={floor.floors} tables={t} base="/orders" />
    </div>
  );
}
