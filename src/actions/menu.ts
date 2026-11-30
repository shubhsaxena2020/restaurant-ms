"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { addonGroups, addons, ingredients, itemAddonGroups, itemOutlets, itemVariants, menuCategories, menuItems, recipeLines, suppliers } from "@/db/schema";
import { formObject, run, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requirePerm } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { parseRupees } from "@/lib/money";
import { isUniqueViolation } from "@/server/common";
import { invalidateCatalog } from "@/server/views";

const ItemInput = z.object({
  id: z.uuid().nullish(),
  name: z.string().trim().min(2, "Enter a name").max(80),
  shortCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,12}$/, "2-12 letters/digits"),
  categoryId: z.uuid("Pick a category"),
  foodType: z.enum(["veg", "nonveg", "egg"]),
  price: z.number().int().min(0).max(10_000_000),
  taxGroupId: z.string().min(1),
  stationCode: z.string().trim().toUpperCase().max(20).nullable(),
  prepMinutes: z.number().int().min(1).max(180),
  packingCharge: z.number().int().min(0).max(100_000),
  description: z.string().trim().max(300),
  onAggregators: z.boolean(),
  active: z.boolean(),
  variants: z.array(z.object({ name: z.string().trim().min(1).max(30), price: z.number().int().min(0).max(10_000_000), recipeFactor: z.number().min(0.05).max(10) })).max(8),
  addonGroupIds: z.array(z.uuid()).max(10),
  recipe: z.array(z.object({ ingredientId: z.uuid(), qty: z.number().positive().max(1000) })).max(40),
  outlets: z.array(z.object({ outletId: z.uuid(), available: z.boolean(), priceOverride: z.number().int().min(0).nullable() })).max(20),
});

export async function saveItemAction(input: z.input<typeof ItemInput>): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("menu.manage");
    const db = await getDb();
    const p = ItemInput.parse(input);
    if (new Set(p.variants.map((v) => v.name.toLowerCase())).size !== p.variants.length) throw new UserError("Portion names must be different.");
    try {
      const id = await db.transaction(async (tx) => {
        const values = { name: p.name, shortCode: p.shortCode, categoryId: p.categoryId, foodType: p.foodType, price: p.variants.length ? p.variants[p.variants.length - 1].price : p.price, taxGroupId: p.taxGroupId, stationCode: p.stationCode || null, prepMinutes: p.prepMinutes, packingCharge: p.packingCharge, description: p.description, onAggregators: p.onAggregators, active: p.active };
        let id = p.id ?? null;
        if (id) await tx.update(menuItems).set(values).where(eq(menuItems.id, id));
        else id = (await tx.insert(menuItems).values(values).returning({ id: menuItems.id }))[0].id;
        // Variants are replaced by name: existing ids are kept so past orders still resolve.
        const existing = await tx.select().from(itemVariants).where(eq(itemVariants.itemId, id));
        for (const [i, v] of p.variants.entries()) {
          const ex = existing.find((e) => e.name.toLowerCase() === v.name.toLowerCase());
          if (ex) await tx.update(itemVariants).set({ name: v.name, price: v.price, recipeFactor: v.recipeFactor, sort: i }).where(eq(itemVariants.id, ex.id));
          else await tx.insert(itemVariants).values({ itemId: id, name: v.name, price: v.price, recipeFactor: v.recipeFactor, sort: i });
        }
        for (const ex of existing) if (!p.variants.some((v) => v.name.toLowerCase() === ex.name.toLowerCase())) await tx.delete(itemVariants).where(eq(itemVariants.id, ex.id));
        await tx.delete(itemAddonGroups).where(eq(itemAddonGroups.itemId, id));
        if (p.addonGroupIds.length) await tx.insert(itemAddonGroups).values(p.addonGroupIds.map((g) => ({ itemId: id!, groupId: g })));
        await tx.delete(recipeLines).where(eq(recipeLines.itemId, id));
        if (p.recipe.length) await tx.insert(recipeLines).values(p.recipe.map((r) => ({ itemId: id!, ingredientId: r.ingredientId, qty: r.qty })));
        await tx.delete(itemOutlets).where(eq(itemOutlets.itemId, id));
        const ov = p.outlets.filter((o) => !o.available || o.priceOverride != null);
        if (ov.length) await tx.insert(itemOutlets).values(ov.map((o) => ({ itemId: id!, outletId: o.outletId, available: o.available, priceOverride: o.priceOverride })));
        return id;
      });
      invalidateCatalog();
      await audit(db, { userId: u.id, userName: u.name, action: p.id ? "menu.item_update" : "menu.item_create", entity: "menu_item", entityId: id, details: { code: p.shortCode, price: p.price, variants: p.variants.length, recipe_lines: p.recipe.length } });
      revalidatePath("/menu");
      return { ok: true, message: "Dish saved", data: { id } };
    } catch (e) {
      if (isUniqueViolation(e)) throw new UserError("That short code is already used by another dish.");
      throw e;
    }
  });
}

/** 86 an item (out of stock) at the current outlet, or bring it back. Kitchen and cashier can do this. */
export async function availabilityAction(input: { itemId: string; available: boolean }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("menu.availability");
    const db = await getDb();
    const outletId = await opOutlet(db, u);
    const itemId = z.uuid().parse(input.itemId);
    const [cur] = await db.select().from(itemOutlets).where(and(eq(itemOutlets.itemId, itemId), eq(itemOutlets.outletId, outletId))).limit(1);
    if (cur) await db.update(itemOutlets).set({ available: input.available }).where(and(eq(itemOutlets.itemId, itemId), eq(itemOutlets.outletId, outletId)));
    else await db.insert(itemOutlets).values({ itemId, outletId, available: input.available });
    invalidateCatalog();
    await audit(db, { userId: u.id, userName: u.name, outletId, action: input.available ? "menu.back_in_stock" : "menu.out_of_stock", entity: "menu_item", entityId: itemId });
    revalidatePath("/menu");
    return { ok: true, message: input.available ? "Back on the menu" : "Marked out of stock (also snoozed on aggregators)" };
  });
}

export async function categoryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("menu.manage");
    const db = await getDb();
    const f = formObject(fd);
    const p = z.object({ name: z.string().trim().min(2).max(40), stationCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,20}$/, "Station code like KITCHEN"), sort: z.coerce.number().int().min(0).max(999).default(0) }).parse(f);
    if (f.id) await db.update(menuCategories).set({ ...p, active: f.active !== "off" }).where(eq(menuCategories.id, z.uuid().parse(f.id)));
    else await db.insert(menuCategories).values(p);
    invalidateCatalog();
    await audit(db, { userId: u.id, userName: u.name, action: "menu.category_save", details: { name: p.name } });
    revalidatePath("/menu");
    return { ok: true, message: "Category saved" };
  });
}

export async function addonGroupAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("menu.manage");
    const db = await getDb();
    const f = formObject(fd);
    const p = z.object({ name: z.string().trim().min(2).max(40), minSelect: z.coerce.number().int().min(0).max(10), maxSelect: z.coerce.number().int().min(1).max(10), addons: z.string().max(1000) }).parse(f);
    if (p.minSelect > p.maxSelect) throw new UserError("Minimum cannot be more than maximum.");
    // One add-on per line: "Extra cheese, 40"
    const list = p.addons
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [name, price] = l.split(",").map((x) => x.trim());
        const paise = parseRupees(price || "0");
        if (!name || paise == null) throw new UserError(`Add-on line "${l}" should look like "Extra cheese, 40".`);
        return { name: name.slice(0, 40), price: paise };
      });
    if (!list.length) throw new UserError("Add at least one add-on.");
    const [g] = await db.insert(addonGroups).values({ name: p.name, minSelect: p.minSelect, maxSelect: p.maxSelect }).returning();
    await db.insert(addons).values(list.map((a) => ({ groupId: g.id, ...a })));
    invalidateCatalog();
    await audit(db, { userId: u.id, userName: u.name, action: "menu.addon_group_create", details: { name: p.name, addons: list.length } });
    revalidatePath("/menu");
    return { ok: true, message: "Add-on group created" };
  });
}

export async function ingredientAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("inventory.manage");
    const db = await getDb();
    const f = formObject(fd);
    const cost = parseRupees(f.cost);
    if (cost == null) throw new UserError("Enter the cost per unit in rupees.");
    const p = z
      .object({ name: z.string().trim().min(2).max(60), unit: z.enum(["kg", "l", "pc", "pack"]), category: z.string().trim().min(2).max(30), reorderLevel: z.coerce.number().min(0).max(100000), parLevel: z.coerce.number().min(0).max(100000), packSize: z.coerce.number().positive().max(10000), leadDays: z.coerce.number().int().min(0).max(30), supplierId: z.uuid().nullish().or(z.literal("").transform(() => null)) })
      .parse(f);
    try {
      if (f.id) await db.update(ingredients).set({ ...p, costPerUnit: cost }).where(eq(ingredients.id, z.uuid().parse(f.id)));
      else await db.insert(ingredients).values({ ...p, costPerUnit: cost });
    } catch (e) {
      if (isUniqueViolation(e)) throw new UserError("An ingredient with that name exists.");
      throw e;
    }
    await audit(db, { userId: u.id, userName: u.name, action: "inventory.ingredient_save", details: { name: p.name } });
    revalidatePath("/inventory");
    return { ok: true, message: "Ingredient saved" };
  });
}

export async function supplierAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("inventory.manage");
    const db = await getDb();
    const p = z.object({ name: z.string().trim().min(2).max(60), phone: z.string().trim().max(15).default(""), gstin: z.string().trim().toUpperCase().max(15).default("") }).parse(formObject(fd));
    await db.insert(suppliers).values(p);
    await audit(db, { userId: u.id, userName: u.name, action: "inventory.supplier_create", details: { name: p.name } });
    revalidatePath("/inventory");
    return { ok: true, message: "Supplier added" };
  });
}
