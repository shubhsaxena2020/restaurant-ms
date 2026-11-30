"use client";

import * as React from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FoodMark } from "@/components/kit";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { CatalogItem } from "@/server/views";

export type CartLine = { key: string; itemId: string; variantId: string | null; addonIds: string[]; qty: number; notes: string; name: string; variantName: string; addonNames: string[]; unit: number; foodType: string };

export function needsDialog(it: CatalogItem) {
  return it.variants.length > 0 || it.addonGroups.length > 0;
}

export function quickLine(it: CatalogItem): CartLine {
  return { key: crypto.randomUUID(), itemId: it.id, variantId: null, addonIds: [], qty: 1, notes: "", name: it.name, variantName: "", addonNames: [], unit: it.price, foodType: it.foodType };
}

/** Portion (Half/Full…), add-ons within each group's min/max, quantity and kitchen note. */
export function ItemDialog({ item, onClose, onAdd }: { item: CatalogItem | null; onClose: () => void; onAdd: (l: CartLine) => void }) {
  if (!item) return null;
  return <ItemDialogBody key={item.id} item={item} onClose={onClose} onAdd={onAdd} />;
}

function ItemDialogBody({ item, onClose, onAdd }: { item: CatalogItem; onClose: () => void; onAdd: (l: CartLine) => void }) {
  const [variant, setVariant] = React.useState<string | null>(item.variants.length ? item.variants[item.variants.length - 1].id : null);
  const [picked, setPicked] = React.useState<string[]>([]);
  const [qty, setQty] = React.useState(1);
  const [notes, setNotes] = React.useState("");
  const v = item.variants.find((x) => x.id === variant);
  const allAddons = item.addonGroups.flatMap((g) => g.addons);
  const unit = (v?.price ?? item.price) + picked.reduce((s, id) => s + (allAddons.find((a) => a.id === id)?.price ?? 0), 0);
  const groupErr = item.addonGroups.find((g) => {
    const n = picked.filter((id) => g.addons.some((a) => a.id === id)).length;
    return n < g.min || n > g.max;
  });
  const toggle = (groupId: string, id: string) => {
    const g = item.addonGroups.find((x) => x.id === groupId)!;
    setPicked((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      const inGroup = cur.filter((x) => g.addons.some((a) => a.id === x));
      if (g.max === 1) return [...cur.filter((x) => !inGroup.includes(x)), id];
      if (inGroup.length >= g.max) return cur;
      return [...cur, id];
    });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FoodMark type={item.foodType} /> {item.name}
          </DialogTitle>
          {item.description && <DialogDescription>{item.description}</DialogDescription>}
        </DialogHeader>
        <div className="grid max-h-[60vh] gap-4 overflow-y-auto">
          {item.variants.length > 0 && (
            <fieldset>
              <legend className="mb-1.5 text-xs font-semibold text-stone-500 uppercase">Portion</legend>
              <div className="flex flex-wrap gap-2">
                {item.variants.map((x) => (
                  <button key={x.id} type="button" onClick={() => setVariant(x.id)} aria-pressed={variant === x.id} className={cn("rounded-lg border px-3 py-2 text-sm", variant === x.id ? "border-[var(--brand)] bg-orange-50 font-semibold" : "bg-white")}>
                    {x.name} · {formatINR(x.price)}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {item.addonGroups.map((g) => (
            <fieldset key={g.id}>
              <legend className="mb-1.5 text-xs font-semibold text-stone-500 uppercase">
                {g.name} <span className="font-normal normal-case">({g.min ? `pick ${g.min}-${g.max}` : `optional, up to ${g.max}`})</span>
              </legend>
              <div className="flex flex-wrap gap-2">
                {g.addons.map((a) => (
                  <button key={a.id} type="button" onClick={() => toggle(g.id, a.id)} aria-pressed={picked.includes(a.id)} className={cn("rounded-lg border px-3 py-2 text-sm", picked.includes(a.id) ? "border-[var(--brand)] bg-orange-50 font-semibold" : "bg-white")}>
                    {a.name}
                    {a.price ? ` +${formatINR(a.price)}` : ""}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
          <label className="grid gap-1.5 text-sm">
            <span className="text-xs font-semibold text-stone-500 uppercase">Note for kitchen</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 140))} placeholder="e.g. less oil, no onion" className="h-10 rounded-lg border px-3" />
          </label>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-500 uppercase">Quantity</span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="icon" onClick={() => setQty((x) => Math.max(1, x - 1))} aria-label="Less">
                <Minus />
              </Button>
              <span className="tabular w-8 text-center text-lg font-semibold">{qty}</span>
              <Button type="button" variant="outline" size="icon" onClick={() => setQty((x) => Math.min(99, x + 1))} aria-label="More">
                <Plus />
              </Button>
            </div>
          </div>
        </div>
        <DialogFooter>
          {groupErr && <p className="mr-auto text-xs text-red-600">Choose {groupErr.name.toLowerCase()}.</p>}
          <Button
            type="button"
            size="lg"
            disabled={Boolean(groupErr)}
            onClick={() => {
              onAdd({ key: crypto.randomUUID(), itemId: item.id, variantId: variant, addonIds: picked, qty, notes: notes.trim(), name: item.name, variantName: v?.name ?? "", addonNames: picked.map((id) => allAddons.find((a) => a.id === id)?.name ?? ""), unit, foodType: item.foodType });
              onClose();
            }}
            data-testid="add-to-order"
          >
            Add {qty} · {formatINR(unit * qty)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
