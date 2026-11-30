import type { Metadata } from "next";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { getDb } from "@/db";
import { reservations, tables, waitlist } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { getSettings } from "@/lib/settings";
import { addDays, businessDate, fmtDate, istInstant, istTime, nowMs } from "@/lib/time";
import { fillTemplate, waLink } from "@/lib/phone";
import { PageHeader, Section, StatusBadge } from "@/components/kit";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/form";
import { reservationAction, waitlistAction } from "@/actions/backoffice";
import { GuestActions } from "@/components/guest-actions";
import { estimateWait } from "@/server/guests";
import { loadFloor } from "@/server/views";

export const metadata: Metadata = { title: "Reservations" };

export default async function ReservationsPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const user = await requirePage("reservations.manage");
  const db = await getDb();
  const [outletId, sp, cfg] = await Promise.all([opOutlet(db, user), searchParams, getSettings(db, ["ops", "brand", "templates"])]);
  const today = businessDate(new Date(), cfg.ops.dayCutoffHour);
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const [list, wait, floor, tbls] = await Promise.all([
    db.select({ r: reservations, table: tables.name }).from(reservations).leftJoin(tables, eq(tables.id, reservations.tableId)).where(and(eq(reservations.outletId, outletId), gte(reservations.at, istInstant(date, "00:00")), lte(reservations.at, istInstant(addDays(date, 1), "04:00")))).orderBy(asc(reservations.at)),
    db.select().from(waitlist).where(and(eq(waitlist.outletId, outletId), inArray(waitlist.status, ["waiting", "notified"]))).orderBy(asc(waitlist.createdAt)),
    loadFloor(db, outletId),
    db.select({ id: tables.id, name: tables.name, seats: tables.seats }).from(tables).where(and(eq(tables.outletId, outletId), eq(tables.active, true))).orderBy(asc(tables.sort)),
  ]);
  const now = nowMs();
  const free = floor.tables.filter((t) => t.status === "free" || t.status === "cleaning" || t.status === "reserved").map((t) => ({ id: t.id, name: t.name, seats: t.seats }));
  const occupied = floor.tables.filter((t) => t.orderId && t.since).map((t) => ({ seats: t.seats, seatedMin: Math.round((now - new Date(t.since!).getTime()) / 60000) }));
  const quote = estimateWait({ partySize: 4, occupied, queueAhead: wait.length });
  return (
    <div className="grid gap-4">
      <PageHeader
        title="Reservations & waitlist"
        description="Book tables ahead, keep a walk-in waitlist with quoted times, and seat parties straight onto a table (opens the order)."
        actions={
          <form method="get" className="flex gap-2">
            <input type="date" name="date" defaultValue={date} className="h-8 rounded-lg border px-2 text-sm" aria-label="Date" />
            <button className="h-8 rounded-lg border bg-white px-3 text-sm">Show</button>
          </form>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Section title={`Bookings · ${fmtDate(date)}`} className="lg:col-span-2">
          <ul className="divide-y" data-testid="reservations">
            {list.map(({ r, table }) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="w-14 font-semibold tabular">{istTime(r.at)}</span>
                <span className="min-w-0 flex-1">
                  <b>{r.name}</b> · {r.partySize} pax {table && `· table ${table}`} <span className="text-xs text-muted-foreground">{r.notes && `· ${r.notes}`} · {r.source}</span>
                </span>
                <StatusBadge status={r.status} />
                {r.status === "booked" && <GuestActions kind="reservation" id={r.id} tables={free} suggested={r.tableId} wa={waLink(r.phone, fillTemplate(cfg.templates.reservation, { name: r.name.split(" ")[0], party: r.partySize, restaurant: cfg.brand.name, when: `${fmtDate(date)} ${istTime(r.at)}` }))} />}
              </li>
            ))}
            {!list.length && <li className="py-6 text-center text-sm text-muted-foreground">No bookings for this day.</li>}
          </ul>
        </Section>
        <Section title="New booking">
          <ActionForm action={reservationAction} className="grid gap-2" resetOnSuccess>
            <Field label="Guest name" name="name" required />
            <Field label="Mobile" name="phone" required inputMode="tel" />
            <div className="grid grid-cols-3 gap-2">
              <Field label="Party" name="partySize" type="number" defaultValue="4" min={1} max={60} required />
              <Field label="Date" name="date" type="date" defaultValue={date} required />
              <Field label="Time" name="time" type="time" defaultValue="20:00" required />
            </div>
            <SelectField label="Table (optional)" name="tableId" options={[{ value: "", label: "Assign on arrival" }, ...tbls.map((t) => ({ value: t.id, label: `${t.name} (${t.seats} seats)` }))]} />
            <Field label="Notes" name="notes" placeholder="Birthday, high chair…" />
            <SelectField label="Source" name="source" options={["phone", "walk-in", "whatsapp", "website"].map((s) => ({ value: s, label: s }))} />
            <SubmitButton data-testid="save-reservation">Save booking</SubmitButton>
          </ActionForm>
        </Section>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Section title={`Waitlist (${wait.length})`} description={`Quoted wait now for a party of 4: about ${quote} min (from how long occupied tables have been seated).`} className="lg:col-span-2">
          <ul className="divide-y" data-testid="waitlist">
            {wait.map((w, i) => (
              <li key={w.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="w-6 text-muted-foreground">{i + 1}.</span>
                <span className="min-w-0 flex-1">
                  <b>{w.name}</b> · {w.partySize} pax · waiting {Math.round((now - w.createdAt.getTime()) / 60000)} min (quoted {w.quotedMin})
                </span>
                <StatusBadge status={w.status} />
                <GuestActions kind="waitlist" id={w.id} tables={free.filter((t) => t.seats >= w.partySize)} wa={waLink(w.phone, fillTemplate(cfg.templates.waitlistReady, { name: w.name.split(" ")[0], restaurant: cfg.brand.name }))} />
              </li>
            ))}
            {!wait.length && <li className="py-6 text-center text-sm text-muted-foreground">Nobody waiting.</li>}
          </ul>
        </Section>
        <Section title="Add walk-in to waitlist">
          <ActionForm action={waitlistAction} className="grid gap-2" resetOnSuccess>
            <Field label="Name" name="name" required />
            <Field label="Mobile" name="phone" required inputMode="tel" />
            <div className="grid grid-cols-2 gap-2">
              <Field label="Party" name="partySize" type="number" defaultValue="2" required />
              <Field label="Quoted minutes" name="quotedMin" type="number" defaultValue={String(quote)} />
            </div>
            <SubmitButton>Add to waitlist</SubmitButton>
          </ActionForm>
        </Section>
      </div>
    </div>
  );
}
