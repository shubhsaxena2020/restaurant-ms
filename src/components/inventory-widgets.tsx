"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/form";
import { formatINR } from "@/lib/money";
import { fmtQty } from "@/lib/qty";
import { countAction, purchaseAction } from "@/actions/backoffice";

type Ing = { id: string; name: string; unit: string; cost: number; supplierId: string | null; qty: number };

export function PurchaseForm({ ingredients, suppliers, today, prefill }: { ingredients: Ing[]; suppliers: { id: string; name: string }[]; today: string; prefill?: { ingredientId: string; qty: number }[] }) {
  const router = useRouter();
  const [supplierId, setSupplier] = React.useState("");
  const [invoiceNo, setInvoice] = React.useState("");
  const [date, setDate] = React.useState(today);
  const [tax, setTax] = React.useState("0");
  const [lines, setLines] = React.useState<{ ingredientId: string; qty: string; cost: string }[]>(() =>
    prefill?.length ? prefill.map((p) => ({ ingredientId: p.ingredientId, qty: String(p.qty), cost: ((ingredients.find((i) => i.id === p.ingredientId)?.cost ?? 0) / 100).toFixed(2) })) : [{ ingredientId: ingredients[0]?.id ?? "", qty: "", cost: ((ingredients[0]?.cost ?? 0) / 100).toFixed(2) }],
  );
  const [busy, setBusy] = React.useState(false);
  const total = lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.cost || 0) * 100, 0);
  const inp = "h-9 rounded-lg border bg-white px-2 text-sm";
  const submit = async () => {
    setBusy(true);
    const r = await purchaseAction({ supplierId: supplierId || null, invoiceNo, date, tax: Math.round(Number(tax || 0) * 100), note: "", lines: lines.filter((l) => Number(l.qty) > 0).map((l) => ({ ingredientId: l.ingredientId, qty: Number(l.qty), unitCost: Math.round(Number(l.cost || 0) * 100) })) }).catch(() => null);
    setBusy(false);
    if (!r || r.error) return toast.error(r?.error ?? "Network problem");
    toast.success(r.message ?? "Saved");
    setLines([{ ingredientId: ingredients[0]?.id ?? "", qty: "", cost: "" }]);
    setInvoice("");
    router.refresh();
  };
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <label className="grid gap-1 text-xs">
          Supplier
          <NativeSelect value={supplierId} onChange={(e) => setSupplier(e.target.value)} className="h-9">
            <option value="">—</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-xs">
          Supplier invoice no.
          <input className={inp} value={invoiceNo} onChange={(e) => setInvoice(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs">
          Date
          <input className={inp} type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs">
          GST paid ₹ (a cost: no ITC at 5%)
          <input className={inp} inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} />
        </label>
      </div>
      {lines.map((l, i) => {
        const ing = ingredients.find((x) => x.id === l.ingredientId);
        return (
          <div key={i} className="grid grid-cols-[1fr_90px_100px_auto] items-center gap-2">
            <NativeSelect value={l.ingredientId} onChange={(e) => setLines((x) => x.map((y, k) => (k === i ? { ...y, ingredientId: e.target.value, cost: ((ingredients.find((z) => z.id === e.target.value)?.cost ?? 0) / 100).toFixed(2) } : y)))} className="h-9" aria-label="Ingredient">
              {ingredients.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} (in stock {fmtQty(g.qty, g.unit)})
                </option>
              ))}
            </NativeSelect>
            <input className={inp} inputMode="decimal" placeholder={`Qty (${ing?.unit})`} value={l.qty} onChange={(e) => setLines((x) => x.map((y, k) => (k === i ? { ...y, qty: e.target.value } : y)))} aria-label="Quantity" data-testid="purchase-qty" />
            <input className={inp} inputMode="decimal" placeholder={`₹ per ${ing?.unit}`} value={l.cost} onChange={(e) => setLines((x) => x.map((y, k) => (k === i ? { ...y, cost: e.target.value } : y)))} aria-label="Rate" />
            <Button variant="ghost" size="icon-sm" aria-label="Remove line" onClick={() => setLines((x) => x.filter((_, k) => k !== i))}>
              <Trash2 />
            </Button>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setLines((x) => [...x, { ingredientId: ingredients[0]?.id ?? "", qty: "", cost: ((ingredients[0]?.cost ?? 0) / 100).toFixed(2) }])}>
          <Plus /> Line
        </Button>
        <span className="ml-auto text-sm">
          Total {formatINR(Math.round(total + Number(tax || 0) * 100))}
        </span>
        <Button disabled={busy} onClick={submit} data-testid="save-purchase">
          Save purchase
        </Button>
      </div>
    </div>
  );
}

export function CountForm({ ingredients }: { ingredients: Ing[] }) {
  const router = useRouter();
  const [counts, setCounts] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [cat, setCat] = React.useState("");
  const submit = async () => {
    const list = Object.entries(counts)
      .filter(([, v]) => v !== "")
      .map(([ingredientId, v]) => ({ ingredientId, counted: Number(v) }));
    if (!list.length) return toast.error("Enter at least one counted quantity.");
    setBusy(true);
    const r = await countAction({ counts: list }).catch(() => null);
    setBusy(false);
    if (!r || r.error) return toast.error(r?.error ?? "Network problem");
    toast.success(r.message ?? "Saved");
    setCounts({});
    router.refresh();
  };
  const cats = [...new Set(ingredients.map((i) => (i as Ing & { category?: string }).category ?? ""))];
  return (
    <div className="grid gap-2">
      <p className="text-xs text-muted-foreground">Enter what is physically on the shelf. Only filled rows are adjusted; the difference is booked as a count adjustment and shown in food-cost variance.</p>
      <div className="flex flex-wrap gap-1.5">
        {["", ...cats].map((c) => (
          <button key={c || "all"} type="button" onClick={() => setCat(c)} className={`rounded-full border px-2.5 py-1 text-xs ${cat === c ? "bg-stone-900 text-white" : "bg-white"}`}>
            {c || "All"}
          </button>
        ))}
      </div>
      <div className="grid max-h-[420px] gap-1 overflow-y-auto">
        {ingredients
          .filter((i) => !cat || (i as Ing & { category?: string }).category === cat)
          .map((i) => (
            <label key={i.id} className="grid grid-cols-[1fr_110px_110px] items-center gap-2 text-sm">
              <span className="truncate">{i.name}</span>
              <span className="text-right text-xs text-muted-foreground">system {fmtQty(i.qty, i.unit)}</span>
              <input value={counts[i.id] ?? ""} onChange={(e) => setCounts((c) => ({ ...c, [i.id]: e.target.value.replace(/[^\d.]/g, "") }))} inputMode="decimal" placeholder={`counted ${i.unit}`} className="h-8 rounded-md border px-2" aria-label={`Counted ${i.name}`} />
            </label>
          ))}
      </div>
      <Button disabled={busy} onClick={submit} className="justify-self-start">
        Save count
      </Button>
    </div>
  );
}
