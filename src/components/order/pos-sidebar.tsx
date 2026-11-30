"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bike, Plus, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ORDER_TYPE_LABEL, SOURCE_LABEL } from "@/components/kit";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { FloorTable } from "@/server/views";
import { openCounterOrderAction, openTableAction } from "@/actions/service";
import { useAct, useAutoRefresh } from "./use-act";
import { useHydrated } from "@/components/use-hydrated";

export const TABLE_TONE: Record<FloorTable["status"], string> = {
  free: "border-emerald-200 bg-emerald-50 text-emerald-900",
  occupied: "border-sky-300 bg-sky-50 text-sky-950",
  billed: "border-amber-300 bg-amber-50 text-amber-950",
  cleaning: "border-stone-300 bg-stone-100 text-stone-600",
  reserved: "border-violet-300 bg-violet-50 text-violet-900",
};

type Counter = { id: string; number: number; type: string; source: string; status: string; customerName: string; table: string | null };

export function PosSidebar({ floors, tables, counter, selected }: { floors: { id: string; name: string }[]; tables: FloorTable[]; counter: Counter[]; selected: string | null }) {
  const router = useRouter();
  const [act, pending] = useAct();
  const hydrated = useHydrated();
  const [tab, setTab] = React.useState<"tables" | "counter">("tables");
  const [newType, setNewType] = React.useState<"takeaway" | "delivery" | null>(null);
  useAutoRefresh(10_000);
  const go = (orderId: string) => router.push(`/pos?order=${orderId}`);
  const openTable = async (t: FloorTable) => {
    if (t.orderId) return go(t.orderId);
    const r = await act(openTableAction, { tableId: t.id, guests: Math.min(2, t.seats) }, { quiet: true, refresh: false });
    if (r?.ok) go((r.data as { orderId: string }).orderId);
  };
  const counterOrders = counter.filter((c) => !c.table);
  return (
    <aside className="flex min-h-0 flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" disabled={!hydrated} onClick={() => setNewType("takeaway")} data-testid="new-takeaway">
          <ShoppingBag /> Takeaway
        </Button>
        <Button variant="outline" disabled={!hydrated} onClick={() => setNewType("delivery")}>
          <Bike /> Delivery
        </Button>
      </div>
      <div className="grid grid-cols-2 rounded-lg bg-stone-100 p-1 text-sm" role="tablist">
        <button role="tab" aria-selected={tab === "tables"} onClick={() => setTab("tables")} className={cn("rounded-md py-1.5 font-medium", tab === "tables" && "bg-white shadow-xs")}>
          Tables
        </button>
        <button role="tab" aria-selected={tab === "counter"} onClick={() => setTab("counter")} className={cn("rounded-md py-1.5 font-medium", tab === "counter" && "bg-white shadow-xs")}>
          Counter ({counterOrders.length})
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "tables" ? (
          floors.map((f) => (
            <div key={f.id} className="mb-3">
              <p className="mb-1.5 text-[10px] font-semibold tracking-widest text-stone-500 uppercase">{f.name}</p>
              <div className="grid grid-cols-3 gap-1.5">
                {tables
                  .filter((t) => t.floorId === f.id)
                  .map((t) => (
                    <button key={t.id} type="button" disabled={pending || !hydrated} onClick={() => openTable(t)} className={cn("rounded-lg border p-1.5 text-left text-xs", TABLE_TONE[t.status], selected && selected === t.orderId && "ring-2 ring-stone-900")} data-testid={`pos-table-${t.name}`}>
                      <span className="block text-sm font-semibold">{t.name}</span>
                      <span className="block truncate">{t.orderId ? formatINR(t.amount) : t.status}</span>
                      {t.readyItems > 0 && <span className="block font-semibold text-emerald-700">{t.readyItems} ready</span>}
                    </button>
                  ))}
              </div>
            </div>
          ))
        ) : (
          <ul className="space-y-1.5">
            {counterOrders.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => go(c.id)} className={cn("w-full rounded-lg border bg-white p-2 text-left text-sm", selected === c.id && "ring-2 ring-stone-900")}>
                  <span className="font-semibold">#{c.number}</span> · {ORDER_TYPE_LABEL[c.type]} · {SOURCE_LABEL[c.source]}
                  <span className="block text-xs text-muted-foreground">
                    {c.customerName || "Walk-in"} · {c.status}
                  </span>
                </button>
              </li>
            ))}
            {!counterOrders.length && <li className="text-sm text-muted-foreground">No running takeaway or delivery orders.</li>}
          </ul>
        )}
      </div>
      <NewCounterDialog
        type={newType}
        onClose={() => setNewType(null)}
        onCreate={async (v) => {
          const r = await act(openCounterOrderAction, v, { quiet: true, refresh: false });
          if (r?.ok) {
            setNewType(null);
            go((r.data as { orderId: string }).orderId);
          }
        }}
        pending={pending}
      />
    </aside>
  );
}

function NewCounterDialog({ type, onClose, onCreate, pending }: { type: "takeaway" | "delivery" | null; onClose: () => void; onCreate: (v: { type: "takeaway" | "delivery"; customerName: string; customerPhone: string; deliveryAddress: string }) => void; pending: boolean }) {
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [addr, setAddr] = React.useState("");
  return (
    <Dialog open={Boolean(type)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New {type === "delivery" ? "delivery (own riders)" : "takeaway"} order</DialogTitle>
          <DialogDescription>Phone is optional for takeaway; it links loyalty points and the e-bill.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="Mobile (optional)" aria-label="Customer mobile" className="h-10 rounded-lg border px-3 text-sm" />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" aria-label="Customer name" className="h-10 rounded-lg border px-3 text-sm" />
          {type === "delivery" && <textarea value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Delivery address" aria-label="Delivery address" className="min-h-20 rounded-lg border px-3 py-2 text-sm" />}
        </div>
        <DialogFooter>
          <Button disabled={pending} onClick={() => type && onCreate({ type, customerName: name, customerPhone: phone, deliveryAddress: addr })} data-testid="create-counter-order">
            <Plus /> Start order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
