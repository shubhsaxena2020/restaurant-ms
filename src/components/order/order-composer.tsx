"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRightLeft, ChefHat, Combine, Gift, Minus, Plus, Printer, Receipt, Scissors, Send, Trash2, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FoodMark, ORDER_TYPE_LABEL, SOURCE_LABEL, StatusBadge } from "@/components/kit";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Catalog, CatalogItem, OrderView } from "@/server/views";
import { addItemsAction, cancelItemAction, cancelOrderAction, complimentaryAction, generateBillAction, guestsAction, mergeAction, moveTableAction, servedAction, setQtyAction } from "@/actions/service";
import { ItemDialog, needsDialog, quickLine, type CartLine } from "./item-dialog";
import { MenuBrowser } from "./menu-browser";
import { ReasonDialog } from "./reason-dialog";
import { useAct } from "./use-act";
import { useHydrated } from "@/components/use-hydrated";
import { useFocusTrap } from "@/components/use-focus-trap";

export type ComposerPerms = { cancelSent: boolean; complimentary: boolean; printBill: boolean };
export type TableOption = { id: string; name: string; status: string; orderId: string | null };
export type Reasons = { cancel: string[]; nc: string[] };

type Props = {
  order: OrderView;
  catalog: Catalog;
  perms: ComposerPerms;
  reasons: Reasons;
  tables: TableOption[];
  layout: "desktop" | "phone";
  onBilled?: (billIds: string[]) => void;
};

export function OrderComposer({ order, catalog, perms, reasons, tables, layout, onBilled }: Props) {
  const [cart, setCart] = React.useState<CartLine[]>([]);
  const [dialogItem, setDialogItem] = React.useState<CatalogItem | null>(null);
  const [cancelId, setCancelId] = React.useState<string | null>(null);
  const [ncId, setNcId] = React.useState<string | null>(null);
  const [cancelOrderOpen, setCancelOrderOpen] = React.useState(false);
  const [moveOpen, setMoveOpen] = React.useState(false);
  const [splitOpen, setSplitOpen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(layout === "desktop");
  const menuRef = React.useRef<HTMLDivElement>(null);
  useFocusTrap(menuRef, layout === "phone" && menuOpen && order.status === "open", () => setMenuOpen(false));
  const [act, actPending] = useAct();
  const hydrated = useHydrated();
  // Buttons stay disabled until this screen is interactive, so early taps are not lost.
  const pending = actPending || !hydrated;
  const storageKey = `rms-cart-${order.id}`;

  // Unsent cart survives an accidental refresh or a dropped connection on the captain's phone.
  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore an unsent cart from this device after hydration
      if (raw) setCart(JSON.parse(raw));
    } catch {}
  }, [storageKey]);
  React.useEffect(() => {
    try {
      if (cart.length) localStorage.setItem(storageKey, JSON.stringify(cart));
      else localStorage.removeItem(storageKey);
    } catch {}
  }, [cart, storageKey]);

  const open = order.status === "open";
  const live = order.items.filter((i) => i.status !== "cancelled");
  const unsent = live.filter((i) => i.status === "new");
  const sent = order.items.filter((i) => i.status !== "new");
  const runningTotal = live.reduce((s, i) => s + (i.complimentary ? 0 : (i.unitPrice + i.addonTotal) * i.qty), 0) + cart.reduce((s, l) => s + l.unit * l.qty, 0);
  const readyCount = live.filter((i) => i.status === "ready").length;

  const pick = (it: CatalogItem) => {
    if (needsDialog(it)) setDialogItem(it);
    else
      setCart((c) => {
        const ex = c.find((l) => l.itemId === it.id && !l.variantId && !l.addonIds.length && !l.notes);
        return ex ? c.map((l) => (l === ex ? { ...l, qty: Math.min(99, l.qty + 1) } : l)) : [...c, quickLine(it)];
      });
  };

  const send = async () => {
    await act(
      addItemsAction,
      { orderId: order.id, lines: cart.map((l) => ({ itemId: l.itemId, variantId: l.variantId, addonIds: l.addonIds, qty: l.qty, notes: l.notes })), fire: true },
      {
        onOk: () => {
          setCart([]);
          if (layout === "phone") setMenuOpen(false);
        },
      },
    );
  };
  const bill = async (splits?: string[][]) => {
    const r = await act(generateBillAction, { orderId: order.id, splits });
    if (r?.ok) {
      setSplitOpen(false);
      onBilled?.((r.data as { billIds: string[] }).billIds);
    }
  };

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="text-lg font-semibold text-stone-900" data-testid="order-title">
          {order.tableName ? `Table ${order.tableName}` : ORDER_TYPE_LABEL[order.type]} <span className="text-sm font-normal text-muted-foreground">· #{order.number}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {SOURCE_LABEL[order.source]}
          {order.captainName ? ` · ${order.captainName}` : ""}
          {order.customerName ? ` · ${order.customerName}` : ""}
          {order.notes ? ` · ${order.notes}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        <StatusBadge status={order.status} />
        {order.type === "dine_in" && open && (
          <label className="flex items-center gap-1 rounded-lg border bg-white px-2 py-1 text-xs">
            <Users className="size-3.5" aria-hidden />
            <span className="sr-only">Guests</span>
            <input type="number" min={0} max={99} defaultValue={order.guests} onBlur={(e) => Number(e.target.value) !== order.guests && act(guestsAction, { orderId: order.id, guests: Number(e.target.value) }, { quiet: true })} className="w-9 bg-transparent text-center" aria-label="Guests" />
          </label>
        )}
      </div>
    </div>
  );

  const itemsList = (
    <ul className="divide-y rounded-lg border bg-white" data-testid="order-items">
      {sent.map((i) => (
        <li key={i.id} className={cn("flex items-start gap-2 px-3 py-2 text-sm", i.status === "cancelled" && "bg-stone-50")}>
          <FoodMark type={catalog.items.find((c) => c.id === i.itemId)?.foodType ?? "veg"} className="mt-1" />
          <div className="min-w-0 flex-1">
            <p className={cn("font-medium", i.status === "cancelled" && "line-through")}>
              {i.qty} × {i.name}
              {i.variantName ? ` (${i.variantName})` : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              {[i.addons.map((a) => a.name).join(", "), i.notes, i.complimentary ? `Complimentary: ${i.ncReason}` : "", i.status === "cancelled" ? `Cancelled: ${i.cancelReason}` : ""].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <span className="tabular text-xs text-stone-600">{i.complimentary ? "NC" : formatINR((i.unitPrice + i.addonTotal) * i.qty)}</span>
            {i.status !== "cancelled" && <StatusBadge status={i.status} />}
            {open && i.status !== "cancelled" && perms.complimentary && (
              <Button variant="ghost" size="icon-xs" title={i.complimentary ? "Remove complimentary" : "Make complimentary"} aria-label={i.complimentary ? `Remove complimentary on ${i.name}` : `Make ${i.name} complimentary`} onClick={() => (i.complimentary ? act(complimentaryAction, { orderItemId: i.id, reason: "", on: false }) : setNcId(i.id))}>
                <Gift />
              </Button>
            )}
            {open && i.status !== "cancelled" && (perms.cancelSent || i.status === "new") && (
              <Button variant="ghost" size="icon-xs" aria-label={`Cancel ${i.name}`} onClick={() => setCancelId(i.id)}>
                <X />
              </Button>
            )}
          </div>
        </li>
      ))}
      {unsent.map((i) => (
        <li key={i.id} className="flex items-center gap-2 bg-amber-50/60 px-3 py-2 text-sm">
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {i.name}
              {i.variantName ? ` (${i.variantName})` : ""}
            </p>
            <p className="text-xs text-amber-800">Not sent to the kitchen yet</p>
          </div>
          <Button variant="outline" size="icon-xs" aria-label="Less" onClick={() => act(setQtyAction, { orderItemId: i.id, qty: i.qty - 1 }, { quiet: true })}>
            <Minus />
          </Button>
          <span className="tabular w-5 text-center">{i.qty}</span>
          <Button variant="outline" size="icon-xs" aria-label="More" onClick={() => act(setQtyAction, { orderItemId: i.id, qty: i.qty + 1 }, { quiet: true })}>
            <Plus />
          </Button>
        </li>
      ))}
      {cart.map((l) => (
        <li key={l.key} className="flex items-center gap-2 bg-orange-50/70 px-3 py-2 text-sm" data-testid="cart-line">
          <FoodMark type={l.foodType} />
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {l.name}
              {l.variantName ? ` (${l.variantName})` : ""}
            </p>
            <p className="text-xs text-muted-foreground">{[l.addonNames.join(", "), l.notes].filter(Boolean).join(" · ") || "New"}</p>
          </div>
          <span className="tabular text-xs">{formatINR(l.unit * l.qty)}</span>
          <Button variant="outline" size="icon-xs" aria-label={`Less ${l.name}`} onClick={() => setCart((c) => c.flatMap((x) => (x.key === l.key ? (x.qty > 1 ? [{ ...x, qty: x.qty - 1 }] : []) : [x])))}>
            <Minus />
          </Button>
          <span className="tabular w-5 text-center">{l.qty}</span>
          <Button variant="outline" size="icon-xs" aria-label={`More ${l.name}`} onClick={() => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: Math.min(99, x.qty + 1) } : x)))}>
            <Plus />
          </Button>
          <Button variant="ghost" size="icon-xs" aria-label={`Remove ${l.name}`} onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))}>
            <Trash2 />
          </Button>
        </li>
      ))}
      {!order.items.length && !cart.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">No items yet. Pick dishes from the menu.</li>}
    </ul>
  );

  const kotLinks = order.kots.length > 0 && (
    <div className="flex flex-wrap gap-1.5 text-xs">
      {order.kots.map((k) => (
        <Link key={k.id} href={`/print/kot/${k.id}`} target="_blank" className={cn("inline-flex items-center gap-1 rounded-md border bg-white px-2 py-1 hover:bg-stone-50", k.kind === "cancel" && "border-red-200 text-red-700")} title="Print KOT">
          <ChefHat className="size-3" /> {k.kind === "cancel" ? "Cancel " : ""}KOT #{k.number} · {k.stationCode.toLowerCase()} · {k.status}
        </Link>
      ))}
    </div>
  );

  const actions = open && (
    <div className="grid gap-2">
      <Button size="lg" className="h-11 text-base" disabled={pending || (!cart.length && !unsent.length)} onClick={send} data-testid="send-kot">
        <Send /> Send to kitchen{cart.length + unsent.length ? ` (${cart.reduce((s, l) => s + l.qty, 0) + unsent.reduce((s, i) => s + i.qty, 0)})` : ""}
      </Button>
      <div className="grid grid-cols-2 gap-2">
        {perms.printBill && (
          <Button variant="outline" disabled={pending || !live.length || cart.length > 0 || unsent.length > 0} onClick={() => bill()} data-testid="print-bill" title={cart.length || unsent.length ? "Send the new items to the kitchen first" : undefined}>
            <Receipt /> Print bill
          </Button>
        )}
        {readyCount > 0 && (
          <Button variant="outline" disabled={pending} onClick={() => act(servedAction, { orderId: order.id })}>
            <ChefHat /> Served ({readyCount})
          </Button>
        )}
        {perms.printBill && live.length > 1 && (
          <Button variant="outline" disabled={pending || cart.length > 0 || unsent.length > 0} onClick={() => setSplitOpen(true)}>
            <Scissors /> Split bill
          </Button>
        )}
        <Button variant="outline" disabled={pending} onClick={() => setMoveOpen(true)}>
          <ArrowRightLeft /> Move / merge
        </Button>
        <Button variant="ghost" className="text-red-700" disabled={pending} onClick={() => setCancelOrderOpen(true)}>
          <X /> Cancel order
        </Button>
      </div>
    </div>
  );

  const body = (
    <div className="flex flex-col gap-3">
      {header}
      {itemsList}
      <div className="flex items-center justify-between rounded-lg bg-stone-900 px-3 py-2 text-white">
        <span className="text-sm">Running total (before tax)</span>
        <span className="tabular text-lg font-semibold" data-testid="running-total">
          {formatINR(runningTotal)}
        </span>
      </div>
      {kotLinks}
      {actions}
    </div>
  );

  return (
    <>
      {layout === "desktop" ? (
        <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
          <div className="min-h-0 min-w-0">{open ? <MenuBrowser catalog={catalog} onPick={pick} /> : <p className="rounded-lg border bg-white p-6 text-sm text-muted-foreground">The bill is printed. Reopen it (manager) to add items.</p>}</div>
          <div className="min-w-0">{body}</div>
        </div>
      ) : (
        <div className={cn("min-w-0", open && "pb-24")}>
          {body}
          {open && (
            <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-white/95 p-3 backdrop-blur">
              <Button size="lg" variant={menuOpen ? "outline" : "default"} className="h-12 w-full text-base" onClick={() => setMenuOpen((m) => !m)} data-testid="toggle-menu">
                {menuOpen ? "Close menu" : "+ Add items"}
              </Button>
            </div>
          )}
          {menuOpen && open && (
            <div ref={menuRef} className="fixed inset-0 z-40 flex flex-col bg-stone-50" role="dialog" aria-modal="true" aria-label="Menu">
              <div className="flex items-center justify-between border-b bg-white px-3 py-2">
                <p className="font-semibold">Add items · {order.tableName ? `Table ${order.tableName}` : `#${order.number}`}</p>
                <Button variant="ghost" size="icon" onClick={() => setMenuOpen(false)} aria-label="Close menu">
                  <X />
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <MenuBrowser catalog={catalog} onPick={pick} compact />
              </div>
              <div className="border-t bg-white p-3">
                <Button size="lg" className="h-12 w-full text-base" disabled={pending || !cart.length} onClick={send} data-testid="send-kot-sheet">
                  <Send /> Send {cart.reduce((s, l) => s + l.qty, 0)} item(s) to kitchen · {formatINR(cart.reduce((s, l) => s + l.unit * l.qty, 0))}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      <ItemDialog item={dialogItem} onClose={() => setDialogItem(null)} onAdd={(l) => setCart((c) => [...c, l])} />
      <ReasonDialog
        open={Boolean(cancelId)}
        title="Cancel item"
        description={order.items.find((i) => i.id === cancelId)?.status !== "new" ? "Already sent to the kitchen: a cancel KOT will print. If cooking started, it is logged as wastage." : undefined}
        reasons={reasons.cancel}
        confirmLabel="Cancel item"
        destructive
        onClose={() => setCancelId(null)}
        onConfirm={async (reason) => {
          const id = cancelId!;
          setCancelId(null);
          await act(cancelItemAction, { orderItemId: id, reason });
        }}
      />
      <ReasonDialog
        open={Boolean(ncId)}
        title="Make complimentary (NC)"
        description="The item stays on the KOT and the bill at ₹0. This is reported to the owner."
        reasons={reasons.nc}
        confirmLabel="Make complimentary"
        onClose={() => setNcId(null)}
        onConfirm={async (reason) => {
          const id = ncId!;
          setNcId(null);
          await act(complimentaryAction, { orderItemId: id, reason, on: true });
        }}
      />
      <ReasonDialog
        open={cancelOrderOpen}
        title="Cancel the whole order"
        description="Every item is cancelled with this reason. Items already sent print cancel KOTs."
        reasons={reasons.cancel}
        confirmLabel="Cancel order"
        destructive
        onClose={() => setCancelOrderOpen(false)}
        onConfirm={async (reason) => {
          setCancelOrderOpen(false);
          await act(cancelOrderAction, { orderId: order.id, reason });
        }}
      />
      <MoveDialog open={moveOpen} onClose={() => setMoveOpen(false)} order={order} tables={tables} onMove={(t) => act(moveTableAction, { orderId: order.id, toTableId: t }).then(() => setMoveOpen(false))} onMerge={(o) => act(mergeAction, { targetOrderId: o, sourceOrderId: order.id }).then(() => setMoveOpen(false))} />
      {splitOpen && <SplitDialog open={splitOpen} onClose={() => setSplitOpen(false)} items={live} onSplit={(s) => bill(s)} pending={pending} />}
    </>
  );
}

function MoveDialog({ open, onClose, order, tables, onMove, onMerge }: { open: boolean; onClose: () => void; order: OrderView; tables: TableOption[]; onMove: (tableId: string) => void; onMerge: (orderId: string) => void }) {
  const free = tables.filter((t) => t.status === "free" || t.status === "cleaning" || t.status === "reserved");
  const busy = tables.filter((t) => t.orderId && t.orderId !== order.id && t.status === "occupied");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Move or merge</DialogTitle>
          <DialogDescription>Move this order to a free table, or merge it into another running table (its items and KOTs move there).</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <p className="mb-1.5 text-xs font-semibold text-stone-500 uppercase">Move to a free table</p>
            <div className="flex flex-wrap gap-2">
              {free.map((t) => (
                <Button key={t.id} variant="outline" size="sm" onClick={() => onMove(t.id)}>
                  <ArrowRightLeft /> {t.name}
                </Button>
              ))}
              {!free.length && <p className="text-sm text-muted-foreground">No free tables.</p>}
            </div>
          </div>
          {order.status === "open" && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-stone-500 uppercase">Merge into</p>
              <div className="flex flex-wrap gap-2">
                {busy.map((t) => (
                  <Button key={t.id} variant="outline" size="sm" onClick={() => onMerge(t.orderId!)}>
                    <Combine /> {t.name}
                  </Button>
                ))}
                {!busy.length && <p className="text-sm text-muted-foreground">No other open tables.</p>}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SplitDialog({ open, onClose, items, onSplit, pending }: { open: boolean; onClose: () => void; items: OrderView["items"]; onSplit: (s: string[][]) => void; pending: boolean }) {
  const [count, setCount] = React.useState(2);
  const [assign, setAssign] = React.useState<Record<string, number>>(() => Object.fromEntries(items.map((i) => [i.id, 0])));
  const groups = Array.from({ length: count }, (_, g) => items.filter((i) => (assign[i.id] ?? 0) === g));
  const valid = groups.every((g) => g.length > 0);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Split bill by items</DialogTitle>
          <DialogDescription>Each split is a separate GST bill with its own number. To split one bill equally, settle it with several payments instead.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 text-sm">
          Number of bills
          {[2, 3, 4].map((n) => (
            <Button key={n} size="sm" variant={count === n ? "default" : "outline"} onClick={() => setCount(n)}>
              {n}
            </Button>
          ))}
        </div>
        <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-lg border">
          {items.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 truncate">
                {i.qty} × {i.name}
                {i.variantName ? ` (${i.variantName})` : ""}
              </span>
              <span className="flex gap-1">
                {Array.from({ length: count }, (_, g) => (
                  <button key={g} type="button" onClick={() => setAssign((a) => ({ ...a, [i.id]: g }))} aria-pressed={(assign[i.id] ?? 0) === g} className={cn("size-7 rounded-md border text-xs font-semibold", (assign[i.id] ?? 0) === g ? "border-stone-900 bg-stone-900 text-white" : "bg-white")}>
                    {g + 1}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          {groups.map((g, k) => `Bill ${k + 1}: ${formatINR(g.reduce((s, i) => s + (i.complimentary ? 0 : (i.unitPrice + i.addonTotal) * i.qty), 0))}`).join(" · ")} (before tax)
        </p>
        <DialogFooter>
          <Button disabled={!valid || pending} onClick={() => onSplit(groups.map((g) => g.map((i) => i.id)))}>
            <Printer /> Create {count} bills
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
