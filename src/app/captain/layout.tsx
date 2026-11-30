import type { Metadata } from "next";
import Link from "next/link";
import { LogOut } from "lucide-react";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { outlets } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { getSetting } from "@/lib/settings";
import { logoutAction } from "@/actions/session";

export const metadata: Metadata = { title: "Captain" };

/** Phone-first shell for captains (waiters): no sidebar, big touch targets. */
export default async function CaptainLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePage("orders.take");
  const db = await getDb();
  const [brand, outletId] = await Promise.all([getSetting(db, "brand"), opOutlet(db, user)]);
  const [o] = await db.select({ name: outlets.name }).from(outlets).where(eq(outlets.id, outletId)).limit(1);
  return (
    <div className="min-h-screen bg-stone-50" style={{ ["--brand" as string]: brand.primaryColor }}>
      {process.env.SHOW_DEMO_BANNER === "1" && <div className="bg-amber-300 px-3 py-0.5 text-center text-[11px] font-medium text-amber-950">DEMO DATA · fictional restaurant</div>}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b bg-white px-3">
        <Link href="/captain" className="min-w-0 leading-tight">
          <span className="block truncate text-sm font-semibold">{brand.shortName}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {o?.name} · {user.name}
          </span>
        </Link>
        <div className="flex items-center gap-1">
          {user.role !== "captain" && (
            <Link href="/dashboard" className="rounded-lg px-2 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100">
              Back office
            </Link>
          )}
          <form action={logoutAction}>
            <button className="rounded-lg p-2 text-stone-600 hover:bg-stone-100" aria-label="Sign out">
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-xl px-3 py-3">{children}</main>
    </div>
  );
}
