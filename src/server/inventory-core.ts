import { and, eq, inArray, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { recipeLines, stock, stockMoves } from "@/db/schema";

export type ConsumptionLine = { itemId: string; recipeFactor: number; addonIds: string[]; qty: number };

/** Rounds a quantity to 3 decimals (numeric(14,3)). */
export const q3 = (n: number) => Math.round(n * 1000) / 1000;

/** Pure: ingredient quantities needed for the given lines, from recipe rows. */
export function computeNeeds(lines: ConsumptionLine[], recipes: { itemId: string | null; addonId: string | null; ingredientId: string; qty: number }[]): Map<string, number> {
  const byItem = new Map<string, { ingredientId: string; qty: number }[]>();
  const byAddon = new Map<string, { ingredientId: string; qty: number }[]>();
  for (const r of recipes) {
    if (r.itemId) (byItem.get(r.itemId) ?? byItem.set(r.itemId, []).get(r.itemId)!).push(r);
    else if (r.addonId) (byAddon.get(r.addonId) ?? byAddon.set(r.addonId, []).get(r.addonId)!).push(r);
  }
  const needs = new Map<string, number>();
  const add = (ing: string, q: number) => needs.set(ing, q3((needs.get(ing) ?? 0) + q));
  for (const l of lines) {
    for (const r of byItem.get(l.itemId) ?? []) add(r.ingredientId, r.qty * l.recipeFactor * l.qty);
    for (const a of l.addonIds) for (const r of byAddon.get(a) ?? []) add(r.ingredientId, r.qty * l.qty);
  }
  return needs;
}

export async function loadRecipes(db: Executor, itemIds: string[], addonIds: string[]) {
  if (!itemIds.length && !addonIds.length) return [];
  const conds = [];
  if (itemIds.length) conds.push(inArray(recipeLines.itemId, itemIds));
  if (addonIds.length) conds.push(inArray(recipeLines.addonId, addonIds));
  return db
    .select({ itemId: recipeLines.itemId, addonId: recipeLines.addonId, ingredientId: recipeLines.ingredientId, qty: recipeLines.qty })
    .from(recipeLines)
    .where(conds.length === 1 ? conds[0] : sql`${conds[0]} or ${conds[1]}`);
}

/**
 * Applies signed quantity changes to outlet stock atomically (UPDATE … qty = qty + delta, safe
 * under concurrency) and writes one stock move per ingredient.
 */
export async function applyStock(
  db: Executor,
  a: { outletId: string; changes: Map<string, number>; kind: (typeof stockMoves.$inferInsert)["kind"]; refType: string; refId: string; reason?: string; by: string | null; businessDate: string; unitCosts?: Map<string, number> },
) {
  // Fixed lock order (by ingredient id) so concurrent KOTs touching overlapping ingredients never deadlock.
  const entries = [...a.changes].filter(([, q]) => q !== 0).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
  if (!entries.length) return;
  // One statement for all ingredients (rows in id order); `excluded.qty` is each row's delta.
  await db
    .insert(stock)
    .values(entries.map(([ingredientId, delta]) => ({ outletId: a.outletId, ingredientId, qty: q3(delta) })))
    .onConflictDoUpdate({ target: [stock.outletId, stock.ingredientId], set: { qty: sql`${stock.qty} + excluded.qty` } });
  await db.insert(stockMoves).values(
    entries.map(([ingredientId, delta]) => ({
      outletId: a.outletId,
      ingredientId,
      qty: q3(delta),
      kind: a.kind,
      unitCost: a.unitCosts?.get(ingredientId) ?? 0,
      refType: a.refType,
      refId: a.refId,
      reason: a.reason ?? "",
      businessDate: a.businessDate,
      by: a.by,
    })),
  );
}

/** Current stock for some ingredients at an outlet (missing rows = 0). */
export async function stockLevels(db: Executor, outletId: string, ingredientIds: string[]): Promise<Map<string, number>> {
  if (!ingredientIds.length) return new Map();
  const rows = await db.select().from(stock).where(and(eq(stock.outletId, outletId), inArray(stock.ingredientId, ingredientIds)));
  return new Map(rows.map((r) => [r.ingredientId, Number(r.qty)]));
}
