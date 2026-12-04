"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bell, ChefHat, Clock, QrCode, Receipt, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { FloorTable } from "@/server/views";
import { cleanTableAction, openTableAction } from "@/actions/service";
import { closeRequestAction } from "@/actions/online";
import { TABLE_TONE } from "@/components/order/pos-sidebar";
import { useAct, useAutoRefresh } from "@/components/order/use-act";
import { useHydrated } from "@/components/use-hydrated";

const REQ: Record<string, string> = { waiter: "Calling waiter", bill: "Wants the bill", water: "Needs water" };

function since(iso: string | null) {
  if (!iso) return "";
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** Live floor for captains and the back office: tap a table to open it or continue its order. */
export function TablesBoard({ floors, tables, base, mine }: { floors: { id: string; name: string }[]; tables: FloorTable[]; base: "/captain/o" | "/orders"; mine?: string }) {
  const router = useRouter();
  const [act, pending] = useAct();
  const hydrated = useHydrated();
  const [openFor, setOpenFor] = React.useState<FloorTable | null>(null);
  const [guests, setGuests] = React.useState(2);
  const [, tick] = React.useState(0);
  useAutoRefresh(8_000);
  React.useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const [floor, setFloor] = React.useState<string>("all");
  const shown = tables.filter((t) => floor === "all" || t.floorId === floor);
  const alerts = tables.filter((t) => t.requests.length || t.pendingQr || t.readyItems);

  const tap = (t: FloorTable) => {
    if (t.orderId) return router.push(`${base}/${t.orderId}`);
    setGuests(Math.min(2, t.seats));
    setOpenFor(t);
  };
  return (
    <div className="grid gap-3">
      {alerts.length > 0 && (
        <ul className="grid gap-1.5" aria-label="Needs attention" data-testid="table-alerts">
          {alerts.map((t) => (
            <li key={t.id} className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm">
              <Bell className="size-4 text-red-600" />
              <span className="min-w-0 flex-1">
                <b>{t.name}</b>: {[...t.requests.map((r) => REQ[r.kind]), t.pendingQr ? `${t.pendingQr} QR order(s) to confirm` : "", t.readyItems ? `${t.readyItems} item(s) ready to serve` : ""].filter(Boolean).join(" · ")}
              </span>
              {t.requests.map((r) => (
                <Button key={r.id} size="xs" variant="outline" disabled={pending} onClick={() => act(closeRequestAction, { id: r.id }, { quiet: true })}>
                  Done
                </Button>
              ))}
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-1.5 overflow-x-auto">
        {[{ id: "all", name: "All floors" }, ...floors].map((f) => (
          <button key={f.id} type="button" onClick={() => setFloor(f.id)} aria-pressed={floor === f.id} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium", floor === f.id ? "border-stone-900 bg-stone-900 text-white" : "bg-white")}>
            {f.name}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5" data-testid="tables-board">
        {shown.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={!hydrated}
            onClick={() => tap(t)}
            className={cn("relative flex min-h-24 flex-col items-start rounded-xl border-2 p-2 text-left", TABLE_TONE[t.status], (t.requests.length > 0 || t.pendingQr > 0) && "attention", mine && t.captain === mine && "outline outline-2 outline-offset-1 outline-stone-900")}
            data-testid={`table-${t.name}`}
            data-status={t.status}
          >
            <span className="flex w-full items-center justify-between">
              <span className="text-lg font-bold">
                <span className="sr-only">Table </span>
                {t.name}
              </span>
              <span className="flex items-center gap-0.5 text-[11px]">
                <Users className="size-3" />
                {t.orderId ? t.guests : t.seats}
              </span>
            </span>
            <span className="text-[11px] font-medium capitalize">{t.status}</span>
            {t.orderId && (
              <>
                <span className="tabular text-xs font-semibold">{formatINR(t.amount)}</span>
                <span className="mt-auto flex flex-wrap items-center gap-1 text-[10px]">
                  <Clock className="size-3" /> {since(t.since)}
                  {t.readyItems > 0 && (
                    <span className="flex items-center gap-0.5 rounded bg-emerald-700 px-1 text-white">
                      <ChefHat className="size-3" />
                      {t.readyItems}
                    </span>
                  )}
                  {t.status === "billed" && <Receipt className="size-3" />}
                </span>
              </>
            )}
            {t.pendingQr > 0 && (
              <span className="absolute top-1 right-1 flex items-center gap-0.5 rounded bg-violet-600 px-1 text-[10px] text-white">
                <QrCode className="size-3" /> {t.pendingQr}
              </span>
            )}
            {t.status === "reserved" && t.reservation && <span className="mt-auto truncate text-[10px]">{t.reservation.name}</span>}
          </button>
        ))}
      </div>
      <p className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
        <span>🟩 Free</span>
        <span>🟦 Occupied</span>
        <span>🟨 Bill printed</span>
        <span>⬜ Cleaning</span>
        <span>🟪 Reserved (next 90 min)</span>
      </p>
      <Dialog open={Boolean(openFor)} onOpenChange={(o) => !o && setOpenFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Open table {openFor?.name}</DialogTitle>
            <DialogDescription>
              {openFor?.status === "cleaning" ? "This table is marked for cleaning. Opening it marks it clean." : `Seats ${openFor?.seats}.`}
              {openFor?.reservation ? ` Reserved for ${openFor.reservation.name} (${openFor.reservation.party}).` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Guests">
            {Array.from({ length: Math.max(8, openFor?.seats ?? 4) }, (_, i) => i + 1).map((n) => (
              <button key={n} type="button" role="radio" aria-checked={guests === n} onClick={() => setGuests(n)} className={cn("size-11 rounded-lg border text-base font-semibold", guests === n ? "border-stone-900 bg-stone-900 text-white" : "bg-white")}>
                {n}
              </button>
            ))}
          </div>
          <DialogFooter className="gap-2">
            {openFor?.status === "cleaning" && (
              <Button variant="outline" disabled={pending} onClick={() => act(cleanTableAction, { tableId: openFor.id }).then(() => setOpenFor(null))}>
                Mark clean only
              </Button>
            )}
            <Button
              size="lg"
              disabled={pending}
              onClick={async () => {
                const r = await act(openTableAction, { tableId: openFor!.id, guests }, { quiet: true, refresh: false });
                if (r?.ok) router.push(`${base}/${(r.data as { orderId: string }).orderId}`);
              }}
              data-testid="open-table"
            >
              Open with {guests} guest{guests > 1 ? "s" : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
