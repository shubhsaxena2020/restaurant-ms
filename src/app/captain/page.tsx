import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { TablesBoard } from "@/components/captain/captain-tables";
import { loadFloor } from "@/server/views";

export default async function CaptainHome() {
  const user = await requirePage("orders.take");
  const db = await getDb();
  const floor = await loadFloor(db, await opOutlet(db, user));
  return (
    <div className="grid gap-3">
      <h1 className="text-lg font-semibold">Tables</h1>
      <TablesBoard floors={floor.floors} tables={floor.tables} base="/captain/o" mine={user.name} />
    </div>
  );
}
