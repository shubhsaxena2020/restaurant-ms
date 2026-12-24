import type { Metadata } from "next";
import Link from "next/link";
import { desc, ilike, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { customers } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { addDays, businessDate, fmtDate, istDate } from "@/lib/time";
import { formatINR } from "@/lib/money";
import { fillTemplate, waLink } from "@/lib/phone";
import { PageHeader, Section, StatCard } from "@/components/kit";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { Button } from "@/components/ui/button";
import { customerAction } from "@/actions/backoffice";

export const metadata: Metadata = { title: "Customers & loyalty" };

const mask = (p: string) => `${p.slice(0, 2)}xxxxx${p.slice(-3)}`;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; seg?: string }> }) {
  await requirePage("customers.view");
  const db = await getDb();
  const [sp, cfg] = await Promise.all([searchParams, getSettings(db, ["brand", "templates", "ops", "loyalty"])]);
  const today = businessDate(new Date(), cfg.ops.dayCutoffHour);
  const q = (sp.q ?? "").trim().slice(0, 40);
  const seg = sp.seg ?? "top";
  const where = q ? or(ilike(customers.name, `%${q}%`), ilike(customers.phone, `%${q.replace(/\D/g, "") || q}%`)) : seg === "lapsed" ? sql`${customers.lastVisitAt} < now() - interval '30 days' and ${customers.visits} >= 3` : seg === "birthday" ? sql`to_char(${customers.birthday}, 'MM-DD') between ${today.slice(5)} and ${addDays(today, 7).slice(5)}` : seg === "due" ? sql`${customers.due} > 0` : undefined;
  const [rows, stats] = await Promise.all([
    db.select().from(customers).where(where).orderBy(desc(customers.spent)).limit(100),
    db.select({ n: sql<number>`count(*)::int`, repeat: sql<number>`count(*) filter (where visits >= 2)::int`, points: sql<number>`coalesce(sum(points),0)::int`, due: sql<number>`coalesce(sum(due),0)::int` }).from(customers),
  ]);
  const s = stats[0];
  const tpl = seg === "birthday" ? cfg.templates.birthday : cfg.templates.winback;
  return (
    <div className="grid gap-4">
      <PageHeader title="Customers & loyalty" description={`Guests are added from bills (phone number). Loyalty: ${cfg.loyalty.earnPer100} points per ₹100, 1 point = ${formatINR(cfg.loyalty.pointValuePaise)}. Marketing messages only to guests who agreed.`} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Guests" value={s.n} />
        <StatCard label="Repeat guests" value={s.n ? `${Math.round((s.repeat * 100) / s.n)}%` : "0%"} sub="2+ visits" />
        <StatCard label="Points outstanding" value={s.points} sub={`liability ${formatINR(s.points * cfg.loyalty.pointValuePaise)}`} />
        <StatCard label="On-account dues" value={formatINR(s.due)} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {[["top", "Top spenders"], ["lapsed", "Regulars not seen 30+ days"], ["birthday", "Birthdays this week"], ["due", "Dues"]].map(([k, l]) => (
          <Link key={k} href={`/customers?seg=${k}`} className={`rounded-full border px-3 py-1.5 text-sm ${seg === k && !q ? "border-stone-900 bg-stone-900 text-white" : "bg-white"}`}>
            {l}
          </Link>
        ))}
        <form method="get" className="ml-auto flex gap-2">
          <input name="q" defaultValue={q} placeholder="Name or mobile" className="h-9 w-48 rounded-lg border bg-white px-3 text-sm" aria-label="Search guests" />
          <Button size="sm" type="submit" variant="outline">
            Search
          </Button>
        </form>
      </div>
      <Section bodyClassName="p-0">
        <div className="overflow-x-auto" tabIndex={0}>
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Guest</th>
                <th className="px-3 py-2">Mobile</th>
                <th className="px-3 py-2 text-right">Visits</th>
                <th className="px-3 py-2 text-right">Spent</th>
                <th className="px-3 py-2 text-right">Points</th>
                <th className="px-3 py-2">Last visit</th>
                <th className="px-3 py-2">Birthday</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-1.5 font-medium">
                    <Link href={`/customers/${c.id}`} className="underline-offset-2 hover:underline">
                      {c.name || "Guest"}
                    </Link>
                  </td>
                  <td className="px-3 py-1.5 font-mono text-xs">{mask(c.phone)}</td>
                  <td className="px-3 py-1.5 text-right tabular">{c.visits}</td>
                  <td className="px-3 py-1.5 text-right tabular">{formatINR(c.spent)}</td>
                  <td className="px-3 py-1.5 text-right tabular">{c.points}</td>
                  <td className="px-3 py-1.5 text-xs">{c.lastVisitAt ? fmtDate(istDate(c.lastVisitAt)) : "—"}</td>
                  <td className="px-3 py-1.5 text-xs">{c.birthday ? fmtDate(c.birthday).replace(/ \d{4}$/, "") : "—"}</td>
                  <td className="px-3 py-1.5">
                    {c.marketingOk && (seg === "lapsed" || seg === "birthday") && (
                      <a className="text-xs font-medium text-emerald-700 underline" target="_blank" rel="noreferrer" href={waLink(c.phone, fillTemplate(tpl, { name: c.name.split(" ")[0] || "there", restaurant: cfg.brand.name, points: c.points }))}>
                        WhatsApp
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Add a guest">
        <ActionForm action={customerAction} className="grid max-w-2xl gap-2 sm:grid-cols-3" resetOnSuccess>
          <Field label="Mobile" name="phone" required inputMode="tel" />
          <Field label="Name" name="name" />
          <Field label="Birthday" name="birthday" type="date" />
          <label className="flex items-center gap-2 text-sm sm:col-span-3">
            <input type="checkbox" name="marketingOk" /> Guest agreed to receive offers on WhatsApp (DPDP consent)
          </label>
          <SubmitButton size="sm" className="justify-self-start">
            Save guest
          </SubmitButton>
        </ActionForm>
      </Section>
    </div>
  );
}
