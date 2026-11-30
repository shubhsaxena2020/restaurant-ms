import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { cashMoves, dayCloses, outlets, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { can } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";
import { businessDate, fmtDate, fmtDateTime } from "@/lib/time";
import { formatINR } from "@/lib/money";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/form";
import { KV, MODE_LABEL, ORDER_TYPE_LABEL, PageHeader, Section, StatusBadge } from "@/components/kit";
import { cashMoveAction, closeDayAction, reopenDayAction } from "@/actions/backoffice";
import { daySummary } from "@/server/dayclose";

export const metadata: Metadata = { title: "Day close" };

export default async function DayClosePage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const user = await requirePage("dayclose.close");
  const db = await getDb();
  const [outletId, ops, sp] = await Promise.all([opOutlet(db, user), getSetting(db, "ops"), searchParams]);
  const today = businessDate(new Date(), ops.dayCutoffHour);
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today ? sp.date : today;
  const [s, [closed], moves, history, [outlet]] = await Promise.all([
    daySummary(db, outletId, date, ops.defaultFloat),
    db.select({ c: dayCloses, by: users.name }).from(dayCloses).leftJoin(users, eq(users.id, dayCloses.closedBy)).where(and(eq(dayCloses.outletId, outletId), eq(dayCloses.businessDate, date))).limit(1),
    db.select().from(cashMoves).where(and(eq(cashMoves.outletId, outletId), eq(cashMoves.businessDate, date))).orderBy(desc(cashMoves.at)),
    db.select().from(dayCloses).where(eq(dayCloses.outletId, outletId)).orderBy(desc(dayCloses.businessDate)).limit(10),
    db.select().from(outlets).where(eq(outlets.id, outletId)).limit(1),
  ]);
  const isClosed = closed && !closed.c.reopenedAt;
  return (
    <div className="grid gap-4">
      <PageHeader
        title={`Day close · ${outlet?.name}`}
        description={`Z-report for business day ${fmtDate(date)}. Count the cash drawer, record the difference, and lock the day.`}
        actions={
          <form className="flex items-center gap-2" method="get">
            <input type="date" name="date" defaultValue={date} max={today} className="h-8 rounded-lg border px-2 text-sm" aria-label="Business date" />
            <button className="h-8 rounded-lg border bg-white px-3 text-sm">Show</button>
          </form>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Z-report" className="lg:col-span-2" actions={isClosed ? <StatusBadge status="settled" label="Closed" /> : <StatusBadge status="open" label="Open" />}>
          <KV
            items={[
              ["Bills settled", s.bills],
              ["Void bills", s.voidBills],
              ["Gross (items)", formatINR(s.gross)],
              ["Discounts + loyalty", formatINR(s.discounts)],
              ["GST collected", formatINR(s.tax)],
              ["Service charge (voluntary)", formatINR(s.serviceCharge)],
              ["Round off", formatINR(s.roundOff)],
              ["Net sales", <b key="n">{formatINR(s.net)}</b>],
              ["Covers (dine-in)", s.covers],
              ["Still open / unpaid orders", s.openOrders ? <span className="text-red-700">{s.openOrders}</span> : 0],
            ]}
          />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-xs font-semibold text-stone-500 uppercase">Payments</p>
              {Object.entries(s.byMode).map(([m, v]) => (
                <p key={m} className="flex justify-between text-sm">
                  <span>{MODE_LABEL[m] ?? m}</span>
                  <span className="tabular">
                    {formatINR(v)}
                    {s.refunds[m] ? ` (refund ${formatINR(s.refunds[m])})` : ""}
                  </span>
                </p>
              ))}
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold text-stone-500 uppercase">By order type</p>
              {Object.entries(s.byType).map(([m, v]) => (
                <p key={m} className="flex justify-between text-sm">
                  <span>{ORDER_TYPE_LABEL[m] ?? m}</span>
                  <span className="tabular">{formatINR(v)}</span>
                </p>
              ))}
            </div>
          </div>
          <div className="mt-4 rounded-lg bg-stone-50 p-3 text-sm">
            <p className="mb-1 text-xs font-semibold text-stone-500 uppercase">Leakage checks</p>
            <p>Items cancelled after KOT: {s.cancelledAfterKot.count} ({formatINR(s.cancelledAfterKot.value)})</p>
            <p>Complimentary items: {s.complimentary.count} ({formatINR(s.complimentary.value)})</p>
            <p>Cancelled orders that had KOTs: {s.kotsWithoutBill}</p>
            <p>Duplicate bill prints: {s.reprints}</p>
          </div>
        </Section>
        <div className="grid content-start gap-4">
          <Section title="Cash drawer">
            <KV items={[["Opening float", formatINR(s.float)], ["Cash sales (net of refunds)", formatINR((s.byMode.cash ?? 0) - (s.refunds.cash ?? 0))], ["Cash in", formatINR(s.cashIn)], ["Cash out (petty)", formatINR(s.cashOut)], ["Expected in drawer", <b key="e">{formatINR(s.expectedCash)}</b>]]} className="sm:grid-cols-1" />
            {!isClosed && date === today && (
              <ActionForm action={cashMoveAction} className="mt-3 grid gap-2" resetOnSuccess>
                <div className="grid grid-cols-2 gap-2">
                  <SelectField label="Type" name="kind" options={[{ value: "out", label: "Cash out (petty)" }, { value: "in", label: "Cash in" }, { value: "float", label: "Set opening float" }]} />
                  <Field label="Amount ₹" name="amount" inputMode="decimal" required />
                </div>
                <Field label="Reason" name="reason" placeholder="e.g. vegetables from mandi" />
                <SubmitButton size="sm" variant="outline">
                  Record
                </SubmitButton>
              </ActionForm>
            )}
            {moves.length > 0 && (
              <ul className="mt-3 space-y-0.5 text-xs text-muted-foreground">
                {moves.map((m) => (
                  <li key={m.id}>
                    {m.kind} {formatINR(m.amount)} {m.reason && `· ${m.reason}`}
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={isClosed ? "Closed" : "Close the day"}>
            {isClosed ? (
              <div className="grid gap-2 text-sm">
                <p>
                  Closed by {closed.by} at {fmtDateTime(closed.c.closedAt)}.
                </p>
                <p>
                  Counted {formatINR(closed.c.countedCash)} vs expected {formatINR(closed.c.expectedCash)}: <b className={closed.c.variance ? "text-red-700" : "text-emerald-700"}>variance {formatINR(closed.c.variance)}</b>
                </p>
                {closed.c.note && <p className="text-muted-foreground">Note: {closed.c.note}</p>}
                {can(user.role, "dayclose.reopen") && (
                  <ActionForm action={reopenDayAction}>
                    <input type="hidden" name="date" value={date} />
                    <SubmitButton size="sm" variant="outline">
                      Reopen day (owner)
                    </SubmitButton>
                  </ActionForm>
                )}
              </div>
            ) : (
              <ActionForm action={closeDayAction} className="grid gap-3">
                <input type="hidden" name="date" value={date} />
                <Field label="Cash counted in drawer ₹" name="counted" inputMode="decimal" required />
                <Field label="Note (required if cash differs by ₹100+ or orders are open)" name="note" />
                {s.openOrders > 0 && (
                  <label className="flex items-center gap-2 text-sm text-red-700">
                    <input type="checkbox" name="force" /> Close anyway with {s.openOrders} open order(s)
                  </label>
                )}
                <SubmitButton data-testid="close-day">Close day & lock</SubmitButton>
                <p className="text-xs text-muted-foreground">After closing, no payments can be recorded for this business day unless the owner reopens it.</p>
              </ActionForm>
            )}
          </Section>
        </div>
      </div>
      <Section title="Recent day closes">
        <ul className="divide-y text-sm">
          {history.map((h) => (
            <li key={h.id} className="flex flex-wrap justify-between gap-2 py-1.5">
              <Link href={`/day-close?date=${h.businessDate}`} className="underline-offset-2 hover:underline">
                {fmtDate(h.businessDate)}
              </Link>
              <span className="tabular">
                expected {formatINR(h.expectedCash)} · counted {formatINR(h.countedCash)} · <span className={h.variance ? "text-red-700" : ""}>variance {formatINR(h.variance)}</span>
                {h.reopenedAt ? " · reopened" : ""}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
