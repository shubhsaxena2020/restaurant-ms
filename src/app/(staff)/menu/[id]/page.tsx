import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { addonGroups, ingredients, itemAddonGroups, itemOutlets, itemVariants, menuCategories, menuItems, outlets, recipeLines, stations } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "@/components/kit";
import { ItemEditor, type ItemFormValue } from "@/components/menu-widgets";

export const metadata: Metadata = { title: "Dish" };

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("menu.manage");
  const { id } = await params;
  const isNew = id === "new";
  if (!isNew && !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [cats, groups, ings, outs, sts, cfg] = await Promise.all([
    db.select().from(menuCategories).orderBy(asc(menuCategories.sort)),
    db.select().from(addonGroups),
    db.select().from(ingredients).where(eq(ingredients.active, true)).orderBy(asc(ingredients.name)),
    db.select().from(outlets).where(eq(outlets.active, true)).orderBy(asc(outlets.createdAt)),
    db.select({ code: stations.code, name: stations.name }).from(stations),
    getSettings(db, ["taxGroups", "billing"]),
  ]);
  let value: ItemFormValue;
  if (isNew) {
    value = { id: null, name: "", shortCode: "", categoryId: cats[0]?.id ?? "", foodType: "veg", price: 0, taxGroupId: cfg.billing.defaultTaxGroupId, stationCode: null, prepMinutes: 15, packingCharge: 1000, description: "", onAggregators: true, active: true, variants: [], addonGroupIds: [], recipe: [], outlets: outs.map((o) => ({ outletId: o.id, name: o.name, available: true, priceOverride: null })) };
  } else {
    const [[it], vars, links, rec, ov] = await Promise.all([
      db.select().from(menuItems).where(eq(menuItems.id, id)).limit(1),
      db.select().from(itemVariants).where(eq(itemVariants.itemId, id)).orderBy(asc(itemVariants.sort)),
      db.select().from(itemAddonGroups).where(eq(itemAddonGroups.itemId, id)),
      db.select().from(recipeLines).where(eq(recipeLines.itemId, id)),
      db.select().from(itemOutlets).where(eq(itemOutlets.itemId, id)),
    ]);
    if (!it) notFound();
    value = {
      id: it.id,
      name: it.name,
      shortCode: it.shortCode,
      categoryId: it.categoryId,
      foodType: it.foodType,
      price: it.price,
      taxGroupId: it.taxGroupId,
      stationCode: it.stationCode,
      prepMinutes: it.prepMinutes,
      packingCharge: it.packingCharge,
      description: it.description,
      onAggregators: it.onAggregators,
      active: it.active,
      variants: vars.map((v) => ({ name: v.name, price: v.price, recipeFactor: v.recipeFactor })),
      addonGroupIds: links.map((l) => l.groupId),
      recipe: rec.map((r) => ({ ingredientId: r.ingredientId, qty: r.qty })),
      outlets: outs.map((o) => {
        const x = ov.find((y) => y.outletId === o.id);
        return { outletId: o.id, name: o.name, available: x ? x.available : true, priceOverride: x?.priceOverride ?? null };
      }),
    };
  }
  const stationOpts = [...new Map(sts.map((s) => [s.code, { value: s.code, label: `${s.code} (${s.name})` }])).values()];
  return (
    <div className="grid gap-4">
      <PageHeader title={isNew ? "New dish" : value.name} back={{ href: "/menu", label: "Menu" }} />
      <ItemEditor
        value={value}
        categories={cats.map((c) => ({ value: c.id, label: c.name }))}
        taxGroups={cfg.taxGroups.map((t) => ({ value: t.id, label: t.name }))}
        stations={stationOpts}
        addonGroups={groups.map((g) => ({ value: g.id, label: g.name }))}
        ingredients={ings.map((i) => ({ id: i.id, name: i.name, unit: i.unit, cost: i.costPerUnit }))}
      />
    </div>
  );
}
