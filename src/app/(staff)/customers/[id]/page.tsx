import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { bills, customers, loyaltyLedger, outlets } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { fmtDate, fmtDateTime } from "@/lib/time";
import { formatINR } from "@/lib/money";
import { KV, PageHeader, Section, StatusBadge } from "@/components/kit";
import { ActionForm, Field, SubmitButton, TextField } from "@/components/form";
import { customerAction } from "@/actions/backoffice";

export const metadata: Metadata = { title: "Guest" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("customers.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [[c], history, ledger] = await Promise.all([
    db.select().from(customers).where(eq(customers.id, id)).limit(1),
    db.select({ b: bills, outlet: outlets.name }).from(bills).innerJoin(outlets, eq(outlets.id, bills.outletId)).where(eq(bills.customerId, id)).orderBy(desc(bills.createdAt)).limit(30),
    db.select().from(loyaltyLedger).where(eq(loyaltyLedger.customerId, id)).orderBy(desc(loyaltyLedger.at)).limit(30),
  ]);
  if (!c) notFound();
  return (
    <div className="grid gap-4">
      <PageHeader title={c.name || "Guest"} description={`${c.visits} visits · spent ${formatINR(c.spent)} · ${c.points} points`} back={{ href: "/customers", label: "Customers" }} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Profile">
          <KV items={[["Mobile", c.phone], ["Email", c.email], ["Birthday", fmtDate(c.birthday)], ["Anniversary", fmtDate(c.anniversary)], ["On-account due", formatINR(c.due)], ["Offers on WhatsApp", c.marketingOk ? "Agreed" : "No"]]} />
          <ActionForm action={customerAction} className="mt-4 grid gap-2 sm:grid-cols-2">
            <input type="hidden" name="id" value={c.id} />
            <Field label="Mobile" name="phone" defaultValue={c.phone} required />
            <Field label="Name" name="name" defaultValue={c.name} />
            <Field label="Email" name="email" defaultValue={c.email} />
            <Field label="Birthday" name="birthday" type="date" defaultValue={c.birthday ?? ""} />
            <Field label="Anniversary" name="anniversary" type="date" defaultValue={c.anniversary ?? ""} />
            <Field label="Tags" name="tags" defaultValue={c.tags} placeholder="jain, corporate, regular" />
            <TextField label="Notes (allergies, preferences)" name="notes" defaultValue={c.notes} className="sm:col-span-2" />
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="marketingOk" defaultChecked={c.marketingOk} /> Agreed to offers on WhatsApp
            </label>
            <SubmitButton size="sm" className="justify-self-start">
              Save
            </SubmitButton>
          </ActionForm>
        </Section>
        <div className="grid content-start gap-4">
          <Section title="Bills">
            <ul className="divide-y text-sm">
              {history.map(({ b, outlet }) => (
                <li key={b.id} className="flex justify-between gap-2 py-1.5">
                  <Link href={`/orders/${b.orderId}`} className="underline-offset-2 hover:underline">
                    {b.number} · {outlet} · {fmtDate(b.businessDate)}
                  </Link>
                  <span className="flex items-center gap-2 tabular">
                    {formatINR(b.total)} <StatusBadge status={b.status} />
                  </span>
                </li>
              ))}
              {!history.length && <li className="text-muted-foreground">No bills yet.</li>}
            </ul>
          </Section>
          <Section title="Loyalty ledger">
            <ul className="divide-y text-sm">
              {ledger.map((l) => (
                <li key={l.id} className="flex justify-between py-1">
                  <span>
                    {fmtDateTime(l.at)} · {l.kind} {l.note && `· ${l.note}`}
                  </span>
                  <span className={`tabular ${l.points < 0 ? "text-red-700" : "text-emerald-700"}`}>{l.points > 0 ? `+${l.points}` : l.points}</span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
