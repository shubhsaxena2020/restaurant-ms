"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/form";
import { formatINR } from "@/lib/money";
import { availabilityAction, saveItemAction } from "@/actions/menu";

export function AvailabilityToggle({ itemId, available, name }: { itemId: string; available: boolean; name: string }) {
  const [on, setOn] = React.useState(available);
  const [busy, setBusy] = React.useState(false);
  return (
    <label className="flex items-center gap-2 text-xs">
      <Switch
        checked={on}
        disabled={busy}
        aria-label={`${name} available`}
        onCheckedChange={async (v) => {
          setBusy(true);
          setOn(v);
          const r = await availabilityAction({ itemId, available: v }).catch(() => null);
          setBusy(false);
          if (!r || r.error) {
            setOn(!v);
            toast.error(r?.error ?? "Network problem");
          } else toast.success(r.message ?? "Saved");
        }}
      />
      {on ? "Available" : <span className="font-semibold text-red-700">Out of stock</span>}
    </label>
  );
}

type Opt = { value: string; label: string };
export type ItemFormValue = {
  id: string | null;
  name: string;
  shortCode: string;
  categoryId: string;
  foodType: "veg" | "nonveg" | "egg";
  price: number;
  taxGroupId: string;
  stationCode: string | null;
  prepMinutes: number;
  packingCharge: number;
  description: string;
  onAggregators: boolean;
  active: boolean;
  variants: { name: string; price: number; recipeFactor: number }[];
  addonGroupIds: string[];
  recipe: { ingredientId: string; qty: number }[];
  outlets: { outletId: string; name: string; available: boolean; priceOverride: number | null }[];
};

const rs = (p: number) => (p / 100).toString();
const ps = (s: string) => Math.round(Number(s || 0) * 100);

/** Dish editor: details, portions (Half/Full with recipe factor), add-on groups, recipe (BOM), per-outlet price and availability. */
export function ItemEditor({ value, categories, taxGroups, stations, addonGroups, ingredients }: { value: ItemFormValue; categories: Opt[]; taxGroups: Opt[]; stations: Opt[]; addonGroups: Opt[]; ingredients: { id: string; name: string; unit: string; cost: number }[] }) {
  const router = useRouter();
  const [v, setV] = React.useState(value);
  const [busy, setBusy] = React.useState(false);
  const set = <K extends keyof ItemFormValue>(k: K, x: ItemFormValue[K]) => setV((cur) => ({ ...cur, [k]: x }));
  const ingMap = new Map(ingredients.map((i) => [i.id, i]));
  const cost = Math.round(v.recipe.reduce((s, r) => s + r.qty * (ingMap.get(r.ingredientId)?.cost ?? 0), 0));
  const basePrice = v.variants.length ? v.variants[v.variants.length - 1].price : v.price;
  const save = async () => {
    setBusy(true);
    const r = await saveItemAction({ ...v, outlets: v.outlets.map(({ outletId, available, priceOverride }) => ({ outletId, available, priceOverride })) }).catch(() => null);
    setBusy(false);
    if (!r || r.error) return toast.error(r?.error ?? "Network problem");
    toast.success(r.message ?? "Saved");
    if (!v.id) router.push(`/menu/${(r.data as { id: string }).id}`);
    else router.refresh();
  };
  const inp = "h-9 w-full rounded-lg border bg-white px-2 text-sm";
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="grid content-start gap-3 rounded-xl border bg-white p-4">
        <h2 className="text-sm font-semibold">Details</h2>
        <div className="grid grid-cols-3 gap-2">
          <label className="col-span-2 grid gap-1 text-xs">
            Name
            <input className={inp} value={v.name} onChange={(e) => set("name", e.target.value)} data-testid="item-name" />
          </label>
          <label className="grid gap-1 text-xs">
            Short code
            <input className={inp} value={v.shortCode} onChange={(e) => set("shortCode", e.target.value.toUpperCase())} data-testid="item-code" />
          </label>
          <label className="grid gap-1 text-xs">
            Category
            <NativeSelect value={v.categoryId} onChange={(e) => set("categoryId", e.target.value)} className="h-9">
              <option value="">Pick…</option>
              {categories.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1 text-xs">
            Type
            <NativeSelect value={v.foodType} onChange={(e) => set("foodType", e.target.value as ItemFormValue["foodType"])} className="h-9">
              <option value="veg">Veg</option>
              <option value="nonveg">Non-veg</option>
              <option value="egg">Egg</option>
            </NativeSelect>
          </label>
          <label className="grid gap-1 text-xs">
            Price ₹ {v.variants.length > 0 && "(uses portions)"}
            <input className={inp} inputMode="decimal" disabled={v.variants.length > 0} value={rs(v.price)} onChange={(e) => set("price", ps(e.target.value))} data-testid="item-price" />
          </label>
          <label className="grid gap-1 text-xs">
            Tax group
            <NativeSelect value={v.taxGroupId} onChange={(e) => set("taxGroupId", e.target.value)} className="h-9">
              {taxGroups.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1 text-xs">
            KOT station
            <NativeSelect value={v.stationCode ?? ""} onChange={(e) => set("stationCode", e.target.value || null)} className="h-9">
              <option value="">Category default</option>
              {stations.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1 text-xs">
            Prep minutes
            <input className={inp} type="number" value={v.prepMinutes} onChange={(e) => set("prepMinutes", Number(e.target.value))} />
          </label>
          <label className="grid gap-1 text-xs">
            Packing ₹ (takeaway)
            <input className={inp} inputMode="decimal" value={rs(v.packingCharge)} onChange={(e) => set("packingCharge", ps(e.target.value))} />
          </label>
          <label className="col-span-3 grid gap-1 text-xs">
            Description (shown on QR menu)
            <input className={inp} value={v.description} onChange={(e) => set("description", e.target.value)} />
          </label>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <Label className="flex items-center gap-2">
            <Switch checked={v.active} onCheckedChange={(x) => set("active", x)} /> On the menu
          </Label>
          <Label className="flex items-center gap-2">
            <Switch checked={v.onAggregators} onCheckedChange={(x) => set("onAggregators", x)} /> Listed on Swiggy/Zomato
          </Label>
        </div>
        <h2 className="mt-2 text-sm font-semibold">Portions (optional)</h2>
        {v.variants.map((x, i) => (
          <div key={i} className="grid grid-cols-[1fr_90px_90px_auto] items-end gap-2">
            <input className={inp} placeholder="Half / Full / Dry…" value={x.name} onChange={(e) => set("variants", v.variants.map((y, k) => (k === i ? { ...y, name: e.target.value } : y)))} aria-label="Portion name" />
            <input className={inp} inputMode="decimal" value={rs(x.price)} onChange={(e) => set("variants", v.variants.map((y, k) => (k === i ? { ...y, price: ps(e.target.value) } : y)))} aria-label="Portion price" />
            <input className={inp} inputMode="decimal" title="Recipe factor (Half = 0.55)" value={x.recipeFactor} onChange={(e) => set("variants", v.variants.map((y, k) => (k === i ? { ...y, recipeFactor: Number(e.target.value) } : y)))} aria-label="Recipe factor" />
            <Button variant="ghost" size="icon-sm" aria-label="Remove portion" onClick={() => set("variants", v.variants.filter((_, k) => k !== i))}>
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button size="sm" variant="outline" className="justify-self-start" onClick={() => set("variants", [...v.variants, { name: v.variants.length ? "Full" : "Half", price: v.price, recipeFactor: v.variants.length ? 1 : 0.55 }])}>
          <Plus /> Add portion
        </Button>
        <h2 className="mt-2 text-sm font-semibold">Add-on groups</h2>
        <div className="flex flex-wrap gap-3 text-sm">
          {addonGroups.map((g) => (
            <label key={g.value} className="flex items-center gap-1.5">
              <input type="checkbox" checked={v.addonGroupIds.includes(g.value)} onChange={(e) => set("addonGroupIds", e.target.checked ? [...v.addonGroupIds, g.value] : v.addonGroupIds.filter((x) => x !== g.value))} />
              {g.label}
            </label>
          ))}
        </div>
      </section>
      <div className="grid content-start gap-4">
        <section className="grid gap-2 rounded-xl border bg-white p-4">
          <h2 className="text-sm font-semibold">Recipe per Full portion (drives stock deduction and food cost)</h2>
          {v.recipe.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_100px_auto] items-center gap-2">
              <NativeSelect value={r.ingredientId} onChange={(e) => set("recipe", v.recipe.map((y, k) => (k === i ? { ...y, ingredientId: e.target.value } : y)))} className="h-9" aria-label="Ingredient">
                {ingredients.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.unit})
                  </option>
                ))}
              </NativeSelect>
              <input className={inp} inputMode="decimal" value={r.qty} onChange={(e) => set("recipe", v.recipe.map((y, k) => (k === i ? { ...y, qty: Number(e.target.value) } : y)))} aria-label="Quantity" />
              <Button variant="ghost" size="icon-sm" aria-label="Remove ingredient" onClick={() => set("recipe", v.recipe.filter((_, k) => k !== i))}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button size="sm" variant="outline" className="justify-self-start" onClick={() => set("recipe", [...v.recipe, { ingredientId: ingredients[0]?.id ?? "", qty: 0.1 }])}>
            <Plus /> Add ingredient
          </Button>
          <p className="text-sm">
            Recipe cost <b>{formatINR(cost)}</b> · food cost <b className={basePrice && cost / basePrice > 0.35 ? "text-red-700" : ""}>{basePrice ? ((cost * 100) / basePrice).toFixed(1) : 0}%</b> of {formatINR(basePrice)} · margin {formatINR(basePrice - cost)}
          </p>
        </section>
        <section className="grid gap-2 rounded-xl border bg-white p-4">
          <h2 className="text-sm font-semibold">Outlets</h2>
          {v.outlets.map((o, i) => (
            <div key={o.outletId} className="grid grid-cols-[1fr_auto_120px] items-center gap-3 text-sm">
              <span>{o.name}</span>
              <Label className="flex items-center gap-2 text-xs">
                <Switch checked={o.available} onCheckedChange={(x) => set("outlets", v.outlets.map((y, k) => (k === i ? { ...y, available: x } : y)))} /> Sold here
              </Label>
              <input className={inp} inputMode="decimal" placeholder="Same price" value={o.priceOverride == null ? "" : rs(o.priceOverride)} onChange={(e) => set("outlets", v.outlets.map((y, k) => (k === i ? { ...y, priceOverride: e.target.value ? ps(e.target.value) : null } : y)))} aria-label={`Price at ${o.name}`} />
            </div>
          ))}
        </section>
        <Button size="lg" disabled={busy} onClick={save} data-testid="save-item">
          Save dish
        </Button>
      </div>
    </div>
  );
}
