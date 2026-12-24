import type { Metadata } from "next";
import { and, desc, ilike, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { aiInteractions, auditLog } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { fmtDateTime } from "@/lib/time";
import { PageHeader, Section } from "@/components/kit";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Audit log" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ action?: string; who?: string }> }) {
  await requirePage("audit.view");
  const sp = await searchParams;
  const db = await getDb();
  const conds: SQL[] = [];
  if (sp.action) conds.push(ilike(auditLog.action, `%${sp.action.slice(0, 40)}%`));
  if (sp.who) conds.push(ilike(auditLog.userName, `%${sp.who.slice(0, 40)}%`));
  const [rows, ai] = await Promise.all([
    db.select().from(auditLog).where(conds.length ? and(...conds) : undefined).orderBy(desc(auditLog.at)).limit(300),
    db.select().from(aiInteractions).orderBy(desc(aiInteractions.at)).limit(20),
  ]);
  return (
    <div className="grid gap-4">
      <PageHeader title="Audit log" description="Every login, money movement, void, discount, reprint, menu/stock/settings change and export. No guest phone numbers are stored here." />
      <form method="get" className="flex flex-wrap gap-2">
        <input name="action" defaultValue={sp.action ?? ""} placeholder="Action (e.g. bill.void, discount)" className="h-9 w-64 rounded-lg border bg-white px-3 text-sm" aria-label="Action filter" />
        <input name="who" defaultValue={sp.who ?? ""} placeholder="Staff name" className="h-9 w-48 rounded-lg border bg-white px-3 text-sm" aria-label="Staff filter" />
        <Button size="sm" type="submit" variant="outline">
          Filter
        </Button>
      </form>
      <Section bodyClassName="p-0">
        <div className="overflow-x-auto" tabIndex={0}>
          <table className="w-full text-sm" data-testid="audit-table">
            <thead className="bg-stone-50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Who</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-1.5 text-xs whitespace-nowrap tabular">{fmtDateTime(r.at)}</td>
                  <td className="px-3 py-1.5">{r.userName || "—"}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{r.action}</td>
                  <td className="max-w-xl truncate px-3 py-1.5 font-mono text-[11px] text-muted-foreground" title={JSON.stringify(r.details)}>
                    {JSON.stringify(r.details)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="AI activity" description="Which engine answered (built-in rules or a configured model) and how long it took.">
        <ul className="space-y-1 text-xs">
          {ai.map((a) => (
            <li key={a.id}>
              {fmtDateTime(a.at)} · {a.feature} · {a.engine} · {a.latencyMs} ms · <span className="text-muted-foreground">{a.output.slice(0, 120)}</span>
            </li>
          ))}
          {!ai.length && <li className="text-muted-foreground">No AI activity yet.</li>}
        </ul>
      </Section>
    </div>
  );
}
