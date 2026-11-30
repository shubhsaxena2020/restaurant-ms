import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db";
import { ingredients, purchaseLines, purchases, stock, suppliers } from "@/db/schema";
import { audit } from "@/lib/audit";
import { UserError } from "@/lib/errors";
import { bizDate, type Actor } from "./common";
import { applyStock, q3 } from "./inventory-core";

export const PurchaseInput = z.object({
  outletId: z.uuid(),
  supplierId: z.uuid().nullish(),
  invoiceNo: z.string().trim().max(40).default(""),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  tax: z.number().int().min(0).default(0),
  note: z.string().trim().max(200).default(""),
  lines: z.array(z.object({ ingredientId: z.uuid(), qty: z.number().positive().max(100000), unitCost: z.number().int().min(0).max(10_000_000) })).min(1, "Add at least one item").max(60),
});

/**
 * Purchase entry: increases stock and updates the ingredient's cost (moving weighted average).
 * GST paid on purchases is a cost for restaurants at 5% (no input tax credit).
 */
export async function recordPurchase(db: DB, input: z.input<typeof PurchaseInput>, actor: Actor) {
  const p = PurchaseInput.parse(input);
  const date = await bizDate(db);
  const r = await db.transaction(async (tx) => {
    const subtotal = p.lines.reduce((s, l) => s + Math.round(l.qty * l.unitCost), 0);
    const [pur] = await tx.insert(purchases).values({ outletId: p.outletId, supplierId: p.supplierId ?? null, invoiceNo: p.invoiceNo, date: p.date, subtotal, tax: p.tax, total: subtotal + p.tax, note: p.note, by: actor.userId }).returning();
    await tx.insert(purchaseLines).values(p.lines.map((l) => ({ purchaseId: pur.id, ingredientId: l.ingredientId, qty: q3(l.qty), unitCost: l.unitCost, amount: Math.round(l.qty * l.unitCost) })));
    for (const l of p.lines) {
      const [ing] = await tx.select().from(ingredients).where(eq(ingredients.id, l.ingredientId)).limit(1);
      if (!ing) throw new UserError("Unknown ingredient.");
      const [st] = await tx.select().from(stock).where(and(eq(stock.outletId, p.outletId), eq(stock.ingredientId, l.ingredientId))).limit(1);
      const onHand = Math.max(0, Number(st?.qty ?? 0));
      const newCost = onHand + l.qty > 0 ? Math.round((onHand * ing.costPerUnit + l.qty * l.unitCost) / (onHand + l.qty)) : l.unitCost;
      await tx.update(ingredients).set({ costPerUnit: newCost }).where(eq(ingredients.id, ing.id));
    }
    const changes = new Map<string, number>();
    const costs = new Map<string, number>();
    for (const l of p.lines) {
      changes.set(l.ingredientId, q3((changes.get(l.ingredientId) ?? 0) + l.qty));
      costs.set(l.ingredientId, l.unitCost);
    }
    await applyStock(tx, { outletId: p.outletId, changes, kind: "purchase", refType: "purchase", refId: pur.id, by: actor.userId, businessDate: date, unitCosts: costs });
    return pur;
  });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: p.outletId, action: "inventory.purchase", entity: "purchase", entityId: r.id, details: { lines: p.lines.length, total: r.total, invoice: p.invoiceNo } });
  return r;
}

export async function recordWastage(db: DB, a: { outletId: string; ingredientId: string; qty: number; reason: string }, actor: Actor) {
  if (!(a.qty > 0)) throw new UserError("Enter the wasted quantity.");
  if (a.reason.trim().length < 2) throw new UserError("Choose a reason.");
  const date = await bizDate(db);
  const [ing] = await db.select().from(ingredients).where(eq(ingredients.id, a.ingredientId)).limit(1);
  if (!ing) throw new UserError("Unknown ingredient.");
  await db.transaction((tx) => applyStock(tx, { outletId: a.outletId, changes: new Map([[ing.id, -q3(a.qty)]]), kind: "wastage", refType: "manual", refId: "", reason: a.reason.trim(), by: actor.userId, businessDate: date, unitCosts: new Map([[ing.id, ing.costPerUnit]]) }));
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: a.outletId, action: "inventory.wastage", entity: "ingredient", entityId: ing.id, details: { qty: a.qty, unit: ing.unit, value: Math.round(a.qty * ing.costPerUnit), reason: a.reason } });
}

/** Physical stock count: books the difference (counted − system) as a count adjustment and returns the variance. */
export async function stockCount(db: DB, a: { outletId: string; counts: { ingredientId: string; counted: number }[] }, actor: Actor) {
  const date = await bizDate(db);
  const result = await db.transaction(async (tx) => {
    const out: { ingredientId: string; system: number; counted: number; diff: number; value: number }[] = [];
    for (const c of a.counts) {
      if (!(c.counted >= 0)) throw new UserError("Counts cannot be negative.");
      await tx.insert(stock).values({ outletId: a.outletId, ingredientId: c.ingredientId, qty: 0 }).onConflictDoNothing();
      const res = await tx.execute(sql`select qty from stock where outlet_id = ${a.outletId} and ingredient_id = ${c.ingredientId} for update`);
      const sys = Number((Array.isArray(res) ? res : (res as { rows: { qty: string }[] }).rows)[0]?.qty ?? 0);
      const diff = q3(c.counted - sys);
      const [ing] = await tx.select().from(ingredients).where(eq(ingredients.id, c.ingredientId)).limit(1);
      if (diff !== 0) await applyStock(tx, { outletId: a.outletId, changes: new Map([[c.ingredientId, diff]]), kind: "count", refType: "count", refId: date, reason: "Physical count", by: actor.userId, businessDate: date, unitCosts: new Map([[c.ingredientId, ing?.costPerUnit ?? 0]]) });
      out.push({ ingredientId: c.ingredientId, system: sys, counted: c.counted, diff, value: Math.round(diff * (ing?.costPerUnit ?? 0)) });
    }
    return out;
  });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: a.outletId, action: "inventory.count", details: { items: result.length, variance_value: result.reduce((s, r) => s + r.value, 0) } });
  return result;
}

export async function transferStock(db: DB, a: { fromOutletId: string; toOutletId: string; ingredientId: string; qty: number }, actor: Actor) {
  if (a.fromOutletId === a.toOutletId) throw new UserError("Pick a different outlet.");
  if (!(a.qty > 0)) throw new UserError("Enter a quantity.");
  const date = await bizDate(db);
  const [ing] = await db.select().from(ingredients).where(eq(ingredients.id, a.ingredientId)).limit(1);
  if (!ing) throw new UserError("Unknown ingredient.");
  const ref = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await applyStock(tx, { outletId: a.fromOutletId, changes: new Map([[ing.id, -q3(a.qty)]]), kind: "transfer_out", refType: "transfer", refId: ref, by: actor.userId, businessDate: date, unitCosts: new Map([[ing.id, ing.costPerUnit]]) });
    await applyStock(tx, { outletId: a.toOutletId, changes: new Map([[ing.id, q3(a.qty)]]), kind: "transfer_in", refType: "transfer", refId: ref, by: actor.userId, businessDate: date, unitCosts: new Map([[ing.id, ing.costPerUnit]]) });
  });
  await audit(db, { userId: actor.userId, userName: actor.userName, outletId: a.fromOutletId, action: "inventory.transfer", entity: "ingredient", entityId: ing.id, details: { qty: a.qty, to: a.toOutletId } });
}

export type StockRow = { id: string; name: string; unit: string; category: string; costPerUnit: number; reorderLevel: number; parLevel: number; packSize: number; leadDays: number; supplierId: string | null; supplier: string | null; qty: number; value: number; low: boolean; negative: boolean };

export async function stockList(db: Executor, outletId: string): Promise<StockRow[]> {
  const rows = await db
    .select({ i: ingredients, qty: stock.qty, supplier: suppliers.name })
    .from(ingredients)
    .leftJoin(stock, and(eq(stock.ingredientId, ingredients.id), eq(stock.outletId, outletId)))
    .leftJoin(suppliers, eq(suppliers.id, ingredients.supplierId))
    .where(eq(ingredients.active, true))
    .orderBy(asc(ingredients.category), asc(ingredients.name));
  return rows.map(({ i, qty, supplier }) => {
    const q = Number(qty ?? 0);
    return { id: i.id, name: i.name, unit: i.unit, category: i.category, costPerUnit: i.costPerUnit, reorderLevel: i.reorderLevel, parLevel: i.parLevel, packSize: i.packSize, leadDays: i.leadDays, supplierId: i.supplierId, supplier, qty: q, value: Math.round(Math.max(0, q) * i.costPerUnit), low: q <= i.reorderLevel, negative: q < 0 };
  });
}

export { fmtQty } from "@/lib/qty";
