import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { ingredients, outlets, purchases, stockMoves, suppliers, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { can } from "@/lib/permissions";
import { getSetting, getSettings } from "@/lib/settings";
import { businessDate, fmtDate, fmtDateTime } from "@/lib/time";
import { formatINR } from "@/lib/money";
import { fmtQty } from "@/lib/qty";
import { cn } from "@/lib/utils";
import { PageHeader, Section, StatCard, StatusBadge } from "@/components/kit";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/form";
import { CountForm, PurchaseForm } from "@/components/inventory-widgets";
import { transferAction, wastageAction } from "@/actions/backoffice";
import { ingredientAction, supplierAction } from "@/actions/menu";
import { stockList } from "@/server/inventory";
import { reorderView } from "@/server/ai";

export const metadata: Metadata = { title: "Inventory" };

const TABS = [
  ["stock", "Stock"],
  ["purchase", "Purchase entry"],
  ["wastage", "Wastage"],
  ["count", "Stock count"],
  ["moves", "Movements"],
  ["setup", "Ingredients & suppliers"],
] as const;

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ tab?: string; reorder?: string }> }) {
  const user = await requirePage("inventory.view");
  const db = await getDb();
  const [outletId, sp, ops] = await Promise.all([opOutlet(db, user), searchParams, getSetting(db, "ops")]);
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "stock";
  const manage = can(user.role, "inventory.manage");
  const today = businessDate(new Date(), ops.dayCutoffHour);
  const [list, sups, [outlet], others, cfg] = await Promise.all([
    stockList(db, outletId),
    db.select().from(suppliers).where(eq(suppliers.active, true)).orderBy(asc(suppliers.name)),
    db.select().from(outlets).where(eq(outlets.id, outletId)).limit(1),
    db.select({ id: outlets.id, name: outlets.name }).from(outlets).where(and(eq(outlets.active, true), ne(outlets.id, outletId))),
    getSettings(db, ["reasons", "ai"]),
  ]);
  const value = list.reduce((s, r) => s + r.value, 0);
  const low = list.filter((r) => r.low);
  const neg = list.filter((r) => r.negative);
  const ings = list.map((r) => ({ id: r.id, name: r.name, unit: r.unit, cost: r.costPerUnit, supplierId: r.supplierId, qty: r.qty, category: r.category }));
  const prefill = sp.reorder === "1" && manage ? (await reorderView(db, outletId, today, cfg.ai.forecastBufferPct)).map((r) => ({ ingredientId: r.id, qty: r.suggest })) : undefined;
  return (
    <div className="grid gap-4">
      <PageHeader title={`Inventory · ${outlet?.name}`} description="Stock is deducted automatically from recipes when a KOT is sent; purchases add it back. Switch outlet from the top bar." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Stock value" value={formatINR(value)} />
        <StatCard label="Low stock" value={low.length} tone={low.length ? "warn" : "good"} sub="at or below reorder level" />
        <StatCard label="Negative stock" value={neg.length} tone={neg.length ? "bad" : "good"} sub="sold more than recorded: check purchases" />
        <StatCard label="Ingredients" value={list.length} />
      </div>
      <nav className="flex flex-wrap gap-1.5" aria-label="Inventory sections">
        {TABS.filter(([k]) => manage || k === "stock" || k === "moves" || (k === "wastage" && can(user.role, "inventory.wastage"))).map(([k, l]) => (
          <Link key={k} href={`/inventory?tab=${k}`} className={cn("rounded-full border px-3 py-1.5 text-sm", tab === k ? "border-stone-900 bg-stone-900 text-white" : "bg-white hover:bg-stone-50")}>
            {l}
          </Link>
        ))}
        {manage && (
          <Link href="/inventory?tab=purchase&reorder=1" className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-900">
            Purchase from reorder suggestions
          </Link>
        )}
      </nav>
      {tab === "stock" && (
        <Section bodyClassName="p-0">
          <div className="overflow-x-auto" tabIndex={0}>
            <table className="w-full text-sm" data-testid="stock-table">
              <thead className="bg-stone-50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Ingredient</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2 text-right">In stock</th>
                  <th className="px-3 py-2 text-right">Reorder at</th>
                  <th className="px-3 py-2 text-right">Par</th>
                  <th className="px-3 py-2 text-right">Cost / unit</th>
                  <th className="px-3 py-2 text-right">Value</th>
                  <th className="px-3 py-2">Supplier</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {list.map((r) => (
                  <tr key={r.id} className={r.negative ? "bg-red-50" : r.low ? "bg-amber-50/60" : ""}>
                    <td className="px-3 py-1.5 font-medium">
                      {r.name} {r.negative ? <StatusBadge status="negative" /> : r.low ? <StatusBadge status="low" /> : null}
                    </td>
                    <td className="px-3 py-1.5 text-xs">{r.category}</td>
                    <td className="px-3 py-1.5 text-right tabular">{fmtQty(r.qty, r.unit)}</td>
                    <td className="px-3 py-1.5 text-right tabular">{fmtQty(r.reorderLevel, r.unit)}</td>
                    <td className="px-3 py-1.5 text-right tabular">{fmtQty(r.parLevel, r.unit)}</td>
                    <td className="px-3 py-1.5 text-right tabular">{formatINR(r.costPerUnit)}</td>
                    <td className="px-3 py-1.5 text-right tabular">{formatINR(r.value)}</td>
                    <td className="px-3 py-1.5 text-xs">{r.supplier ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
      {tab === "purchase" && manage && <PurchaseSection ings={ings} sups={sups} today={today} prefill={prefill} outletId={outletId} />}
      {tab === "wastage" && (
        <Section title="Record wastage" description="Spoiled, burnt, returned or over-produced stock. It is reported separately from sales so food-cost variance is explainable.">
          <ActionForm action={wastageAction} className="grid max-w-xl gap-2" resetOnSuccess>
            <SelectField label="Ingredient" name="ingredientId" options={ings.map((i) => ({ value: i.id, label: `${i.name} (${i.unit})` }))} />
            <div className="grid grid-cols-2 gap-2">
              <Field label="Quantity" name="qty" inputMode="decimal" required />
              <SelectField label="Reason" name="reason" options={cfg.reasons.wastage.map((r) => ({ value: r, label: r }))} />
            </div>
            <SubmitButton className="justify-self-start">Record wastage</SubmitButton>
          </ActionForm>
        </Section>
      )}
      {tab === "count" && manage && (
        <Section title="Physical stock count">
          <CountForm ingredients={ings} />
        </Section>
      )}
      {tab === "moves" && <Moves outletId={outletId} />}
      {tab === "setup" && manage && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Section title="Add ingredient">
            <ActionForm action={ingredientAction} className="grid gap-2" resetOnSuccess>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Name" name="name" required className="col-span-2" />
                <SelectField label="Unit" name="unit" options={["kg", "l", "pc", "pack"].map((u) => ({ value: u, label: u }))} />
                <Field label="Category" name="category" defaultValue="Grocery" />
                <Field label="Cost ₹ / unit" name="cost" inputMode="decimal" required />
                <Field label="Pack size" name="packSize" defaultValue="1" />
                <Field label="Reorder level" name="reorderLevel" defaultValue="1" />
                <Field label="Par level" name="parLevel" defaultValue="5" />
                <Field label="Lead days" name="leadDays" defaultValue="1" />
              </div>
              <SelectField label="Supplier" name="supplierId" options={[{ value: "", label: "—" }, ...sups.map((s) => ({ value: s.id, label: s.name }))]} />
              <SubmitButton size="sm" className="justify-self-start">
                Add ingredient
              </SubmitButton>
            </ActionForm>
          </Section>
          <div className="grid content-start gap-4">
            <Section title="Suppliers">
              <ul className="mb-3 space-y-0.5 text-sm">
                {sups.map((s) => (
                  <li key={s.id}>
                    {s.name} {s.phone && <span className="text-muted-foreground">· {s.phone}</span>}
                  </li>
                ))}
              </ul>
              <ActionForm action={supplierAction} className="grid gap-2" resetOnSuccess>
                <div className="grid grid-cols-3 gap-2">
                  <Field label="Name" name="name" required />
                  <Field label="Phone" name="phone" />
                  <Field label="GSTIN" name="gstin" />
                </div>
                <SubmitButton size="sm" className="justify-self-start">
                  Add supplier
                </SubmitButton>
              </ActionForm>
            </Section>
            {others.length > 0 && (
              <Section title="Transfer stock to another outlet">
                <ActionForm action={transferAction} className="grid gap-2" resetOnSuccess>
                  <SelectField label="Ingredient" name="ingredientId" options={ings.map((i) => ({ value: i.id, label: `${i.name} (${fmtQty(i.qty, i.unit)})` }))} />
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Quantity" name="qty" inputMode="decimal" required />
                    <SelectField label="To outlet" name="toOutletId" options={others.map((o) => ({ value: o.id, label: o.name }))} />
                  </div>
                  <SubmitButton size="sm" className="justify-self-start">
                    Transfer
                  </SubmitButton>
                </ActionForm>
              </Section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

async function PurchaseSection({ ings, sups, today, prefill, outletId }: { ings: Parameters<typeof PurchaseForm>[0]["ingredients"]; sups: { id: string; name: string }[]; today: string; prefill?: { ingredientId: string; qty: number }[]; outletId: string }) {
  const db = await getDb();
  const recent = await db.select({ p: purchases, s: suppliers.name, by: users.name }).from(purchases).leftJoin(suppliers, eq(suppliers.id, purchases.supplierId)).leftJoin(users, eq(users.id, purchases.by)).where(eq(purchases.outletId, outletId)).orderBy(desc(purchases.createdAt)).limit(15);
  return (
    <div className="grid gap-4">
      <Section title="Purchase entry (goods received)" description={prefill ? "Pre-filled from the AI reorder suggestions: adjust and save when the goods arrive." : undefined}>
        <PurchaseForm ingredients={ings} suppliers={sups} today={today} prefill={prefill} />
      </Section>
      <Section title="Recent purchases">
        <ul className="divide-y text-sm">
          {recent.map(({ p, s, by }) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-2 py-1.5">
              <span>
                {fmtDate(p.date)} · {s ?? "—"} {p.invoiceNo && <span className="text-muted-foreground">· {p.invoiceNo}</span>}
              </span>
              <span className="tabular">
                {formatINR(p.total)} <span className="text-xs text-muted-foreground">· {by}</span>
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

async function Moves({ outletId }: { outletId: string }) {
  const db = await getDb();
  const rows = await db.select({ m: stockMoves, name: ingredients.name, unit: ingredients.unit }).from(stockMoves).innerJoin(ingredients, eq(ingredients.id, stockMoves.ingredientId)).where(eq(stockMoves.outletId, outletId)).orderBy(desc(stockMoves.at)).limit(120);
  return (
    <Section title="Latest stock movements" bodyClassName="p-0">
      <div className="overflow-x-auto" tabIndex={0}>
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2">When</th>
              <th className="px-3 py-2">Ingredient</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2 text-right">Qty</th>
              <th className="px-3 py-2">Note</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map(({ m, name, unit }) => (
              <tr key={m.id}>
                <td className="px-3 py-1.5 tabular text-xs">{fmtDateTime(m.at)}</td>
                <td className="px-3 py-1.5">{name}</td>
                <td className="px-3 py-1.5 text-xs capitalize">{m.kind.replace("_", " ")}</td>
                <td className={`px-3 py-1.5 text-right tabular ${m.qty < 0 ? "text-red-700" : "text-emerald-700"}`}>{fmtQty(m.qty, unit)}</td>
                <td className="px-3 py-1.5 text-xs text-muted-foreground">{m.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
