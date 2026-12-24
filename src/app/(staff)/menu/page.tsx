import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { addonGroups, addons, itemOutlets, itemVariants, menuCategories, menuItems } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { FoodMark, PageHeader, Section, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { ActionForm, Field, SubmitButton, TextField } from "@/components/form";
import { AvailabilityToggle } from "@/components/menu-widgets";
import { addonGroupAction, categoryAction } from "@/actions/menu";
import { itemCosts } from "@/server/stats";

export const metadata: Metadata = { title: "Menu & recipes" };

export default async function MenuPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requirePage("menu.view");
  const db = await getDb();
  const [outletId, sp] = await Promise.all([opOutlet(db, user), searchParams]);
  const [cats, items, vars, ov, costs, groups, ads] = await Promise.all([
    db.select().from(menuCategories).orderBy(asc(menuCategories.sort)),
    db.select().from(menuItems).orderBy(asc(menuItems.sort)),
    db.select().from(itemVariants).orderBy(asc(itemVariants.sort)),
    db.select().from(itemOutlets).where(eq(itemOutlets.outletId, outletId)),
    itemCosts(db),
    db.select().from(addonGroups),
    db.select().from(addons),
  ]);
  const manage = can(user.role, "menu.manage");
  const avail = can(user.role, "menu.availability");
  const q = (sp.q ?? "").toLowerCase().trim();
  return (
    <div className="grid gap-4">
      <PageHeader
        title="Menu & recipes"
        description={`${items.length} dishes in ${cats.length} categories. Food cost uses each dish's recipe and today's ingredient costs. Out-of-stock (86) is per outlet and also snoozes the dish on aggregators.`}
        actions={
          manage && (
            <Button asChild>
              <Link href="/menu/new">
                <Plus /> New dish
              </Link>
            </Button>
          )
        }
      />
      <form method="get" className="flex gap-2">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search dish or code" className="h-9 w-64 rounded-lg border bg-white px-3 text-sm" aria-label="Search menu" />
        <Button type="submit" size="sm" variant="outline">
          Search
        </Button>
      </form>
      {cats.map((c) => {
        const list = items.filter((i) => i.categoryId === c.id && (!q || i.name.toLowerCase().includes(q) || i.shortCode.toLowerCase().includes(q)));
        if (!list.length) return null;
        return (
          <Section key={c.id} title={c.name} description={`KOT station ${c.stationCode}${c.active ? "" : " · hidden"}`} bodyClassName="p-0">
            <div className="overflow-x-auto" tabIndex={0}>
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Dish</th>
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2 text-right">Price</th>
                    <th className="px-3 py-2 text-right">Recipe cost</th>
                    <th className="px-3 py-2 text-right">Food cost</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">This outlet</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {list.map((i) => {
                    const v = vars.filter((x) => x.itemId === i.id);
                    const o = ov.find((x) => x.itemId === i.id);
                    const price = o?.priceOverride ?? (v.length ? v[v.length - 1].price : i.price);
                    const cost = costs.get(i.id) ?? 0;
                    const fc = price ? (cost * 100) / price : 0;
                    return (
                      <tr key={i.id}>
                        <td className="px-3 py-1.5">
                          <span className="flex items-center gap-2">
                            <FoodMark type={i.foodType} />
                            {manage ? (
                              <Link href={`/menu/${i.id}`} className="font-medium underline-offset-2 hover:underline">
                                {i.name}
                              </Link>
                            ) : (
                              <span className="font-medium">{i.name}</span>
                            )}
                          </span>
                          {v.length > 0 && <span className="pl-5 text-xs text-muted-foreground">{v.map((x) => `${x.name} ${formatINR(x.price)}`).join(" · ")}</span>}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-xs">{i.shortCode}</td>
                        <td className="px-3 py-1.5 text-right tabular">{formatINR(price)}</td>
                        <td className="px-3 py-1.5 text-right tabular">{cost ? formatINR(cost) : "—"}</td>
                        <td className={`px-3 py-1.5 text-right tabular ${fc > 35 ? "text-red-700" : ""}`}>{cost ? `${fc.toFixed(0)}%` : "no recipe"}</td>
                        <td className="px-3 py-1.5">{i.active ? <StatusBadge status="active" /> : <StatusBadge status="inactive" />}</td>
                        <td className="px-3 py-1.5">{avail ? <AvailabilityToggle itemId={i.id} available={o ? o.available : true} name={i.name} /> : o && !o.available ? "Out of stock" : "Available"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>
        );
      })}
      {manage && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Section title="Add category" description="Station code routes the category's KOTs (KITCHEN, TANDOOR, CHINESE, SOUTH, BEV, or your own from Settings → Stations).">
            <ActionForm action={categoryAction} className="grid gap-2" resetOnSuccess>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Name" name="name" required className="col-span-2" />
                <Field label="Station code" name="stationCode" defaultValue="KITCHEN" required />
              </div>
              <Field label="Sort order" name="sort" type="number" defaultValue="50" />
              <SubmitButton size="sm">Add category</SubmitButton>
            </ActionForm>
          </Section>
          <Section title="Add-on groups" description={groups.map((g) => `${g.name} (${ads.filter((a) => a.groupId === g.id).length})`).join(" · ")}>
            <ActionForm action={addonGroupAction} className="grid gap-2" resetOnSuccess>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Group name" name="name" required className="col-span-3" />
                <Field label="Min picks" name="minSelect" type="number" defaultValue="0" />
                <Field label="Max picks" name="maxSelect" type="number" defaultValue="2" />
              </div>
              <TextField label="Add-ons (one per line: name, price ₹)" name="addons" placeholder={"Extra cheese, 40\nJain (no onion/garlic), 0"} />
              <SubmitButton size="sm">Create group</SubmitButton>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
