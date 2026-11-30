"use client";

import * as React from "react";
import { BellRing, Droplets, Minus, Plus, Receipt, ShoppingCart, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FoodMark } from "@/components/kit";
import { ItemDialog, needsDialog, quickLine, type CartLine } from "@/components/order/item-dialog";
import { MenuBrowser } from "@/components/order/menu-browser";
import { formatINR } from "@/lib/money";
import type { Catalog, CatalogItem } from "@/server/views";
import { guestOrderAction, guestRequestAction } from "@/actions/online";
import { useHydrated } from "@/components/use-hydrated";

type Placed = { id: string; at: number; status: string; summary: string };

export function GuestMenu({ token, brand, outlet, tableName, catalog, orderingEnabled, pricesNote, demo }: { token: string; brand: { name: string; tagline: string }; outlet: { name: string; fssai: string }; tableName: string; catalog: Catalog; orderingEnabled: boolean; pricesNote: string; demo: boolean }) {
  const [cart, setCart] = React.useState<CartLine[]>([]);
  const [item, setItem] = React.useState<CatalogItem | null>(null);
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const hydrated = useHydrated();
  const [placed, setPlaced] = React.useState<Placed[]>([]);
  const key = `rms-guest-${token.slice(0, 12)}`;

  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore this device's orders after hydration
      if (raw) setPlaced((JSON.parse(raw) as Placed[]).filter((p) => Date.now() - p.at < 4 * 3600_000));
    } catch {}
  }, [key]);
  React.useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(placed));
    } catch {}
  }, [placed, key]);
  const pendingIds = placed.filter((p) => p.status === "pending").map((p) => p.id).join(",");
  React.useEffect(() => {
    if (!pendingIds) return;
    const poll = async () => {
      try {
        const r = await fetch(`/api/q/status?t=${encodeURIComponent(token)}&ids=${pendingIds}`, { cache: "no-store" });
        const j = (await r.json()) as { orders: { id: string; status: string }[] };
        setPlaced((cur) => cur.map((p) => ({ ...p, status: j.orders.find((o) => o.id === p.id)?.status ?? p.status })));
      } catch {}
    };
    const t = setInterval(poll, 6000);
    poll();
    return () => clearInterval(t);
  }, [pendingIds, token]);

  const pick = (it: CatalogItem) => {
    if (!orderingEnabled) return;
    if (needsDialog(it)) setItem(it);
    else {
      setCart((c) => [...c, quickLine(it)]);
      toast.success(`${it.name} added`, { duration: 1200 });
    }
  };
  const total = cart.reduce((s, l) => s + l.unit * l.qty, 0);
  const count = cart.reduce((s, l) => s + l.qty, 0);
  const place = async () => {
    setBusy(true);
    try {
      const r = await guestOrderAction({ token, order: { items: cart.map((l) => ({ itemId: l.itemId, variantId: l.variantId, addonIds: l.addonIds, qty: l.qty, notes: l.notes })), guestName: name } });
      if (r.error) toast.error(r.error);
      else {
        toast.success(r.message ?? "Order sent");
        setPlaced((p) => [{ id: (r.data as { id: string }).id, at: Date.now(), status: "pending", summary: cart.map((l) => `${l.qty} × ${l.name}`).join(", ") }, ...p]);
        setCart([]);
        setOpen(false);
      }
    } catch {
      toast.error("Network problem. Please try again or call a waiter.");
    } finally {
      setBusy(false);
    }
  };
  const request = async (kind: "waiter" | "bill" | "water") => {
    const r = await guestRequestAction({ token, kind }).catch(() => null);
    if (!r || r.error) toast.error(r?.error ?? "Network problem");
    else toast.success(r.message ?? "Sent");
  };

  return (
    <div className="min-h-screen bg-stone-50 pb-28">
      {demo && <div className="bg-amber-300 px-3 py-0.5 text-center text-[11px] font-medium text-amber-950">DEMO restaurant · orders go to a demo kitchen</div>}
      <header className="bg-stone-950 px-4 pt-5 pb-4 text-white">
        <p className="text-lg font-semibold">{brand.name}</p>
        <p className="text-xs text-stone-400">
          {outlet.name} · Table <b className="text-white" data-testid="guest-table">{tableName}</b>
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <button disabled={!hydrated} onClick={() => request("waiter")} className="flex flex-col items-center gap-1 rounded-lg bg-white/10 py-2 text-xs" data-testid="call-waiter">
            <BellRing className="size-4" /> Call waiter
          </button>
          <button disabled={!hydrated} onClick={() => request("water")} className="flex flex-col items-center gap-1 rounded-lg bg-white/10 py-2 text-xs">
            <Droplets className="size-4" /> Water
          </button>
          <button disabled={!hydrated} onClick={() => request("bill")} className="flex flex-col items-center gap-1 rounded-lg bg-white/10 py-2 text-xs">
            <Receipt className="size-4" /> Bring bill
          </button>
        </div>
      </header>
      {placed.length > 0 && (
        <section className="mx-3 mt-3 rounded-xl border bg-white p-3 text-sm" data-testid="guest-orders">
          <p className="mb-1 text-xs font-semibold text-stone-500 uppercase">Your orders</p>
          {placed.map((p) => (
            <p key={p.id} className="flex justify-between gap-2">
              <span className="truncate">{p.summary}</span>
              <b className={p.status === "accepted" ? "text-emerald-700" : p.status === "rejected" ? "text-red-700" : "text-amber-700"} data-testid="guest-order-status">
                {p.status === "accepted" ? "In the kitchen" : p.status === "rejected" ? "Declined: please call a waiter" : "Waiting for confirmation"}
              </b>
            </p>
          ))}
        </section>
      )}
      <main className="p-3">
        {!orderingEnabled && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Ordering from the table is off right now. Browse the menu and call a waiter to order.</p>}
        <MenuBrowser catalog={catalog} onPick={pick} compact />
        <p className="mt-4 text-center text-[11px] text-muted-foreground">
          {pricesNote} No service charge is added to your bill. FSSAI Lic. No. {outlet.fssai}
        </p>
      </main>
      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-white p-3">
          <Button size="lg" className="h-12 w-full text-base" onClick={() => setOpen(true)} data-testid="guest-cart">
            <ShoppingCart /> View order · {count} item{count > 1 ? "s" : ""} · {formatINR(total)}
          </Button>
        </div>
      )}
      {open && (
        <div className="fixed inset-0 z-40 flex flex-col bg-white" role="dialog" aria-label="Your order">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <p className="font-semibold">Your order · Table {tableName}</p>
            <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close">
              <X />
            </Button>
          </div>
          <ul className="flex-1 divide-y overflow-y-auto">
            {cart.map((l) => (
              <li key={l.key} className="flex items-center gap-2 px-4 py-3 text-sm">
                <FoodMark type={l.foodType} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {l.name}
                    {l.variantName ? ` (${l.variantName})` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground">{[l.addonNames.join(", "), l.notes].filter(Boolean).join(" · ")}</p>
                </div>
                <Button variant="outline" size="icon-sm" aria-label="Less" onClick={() => setCart((c) => c.flatMap((x) => (x.key === l.key ? (x.qty > 1 ? [{ ...x, qty: x.qty - 1 }] : []) : [x])))}>
                  <Minus />
                </Button>
                <span className="w-5 text-center">{l.qty}</span>
                <Button variant="outline" size="icon-sm" aria-label="More" onClick={() => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: Math.min(20, x.qty + 1) } : x)))}>
                  <Plus />
                </Button>
              </li>
            ))}
          </ul>
          <div className="grid gap-2 border-t p-4">
            <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder="Your name (optional)" aria-label="Your name" className="h-11 rounded-lg border px-3" />
            <p className="text-xs text-muted-foreground">A waiter confirms your order before it goes to the kitchen. You pay at the end of your meal.</p>
            <Button size="lg" className="h-12 text-base" disabled={busy || !cart.length} onClick={place} data-testid="guest-place">
              Place order · {formatINR(total)}
            </Button>
          </div>
        </div>
      )}
      <ItemDialog item={item} onClose={() => setItem(null)} onAdd={(l) => setCart((c) => [...c, l])} />
    </div>
  );
}
