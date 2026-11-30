import type { Metadata } from "next";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { attendance, roster } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { fmtDate, istTime, todayIST } from "@/lib/time";
import { PageHeader, Section } from "@/components/kit";
import { ActionForm, SubmitButton } from "@/components/form";
import { clockAction } from "@/actions/backoffice";

export const metadata: Metadata = { title: "Clock in / out" };

export default async function ClockPage() {
  const user = await requirePage("clock.self");
  const db = await getDb();
  const today = todayIST();
  const [mine, [r], shifts] = await Promise.all([
    db.select().from(attendance).where(eq(attendance.userId, user.id)).orderBy(desc(attendance.date)).limit(14),
    db.select().from(roster).where(and(eq(roster.userId, user.id), eq(roster.date, today))).limit(1),
    getSetting(db, "shifts"),
  ]);
  const t = mine.find((a) => a.date === today);
  const shift = shifts.find((s) => s.id === r?.shiftId);
  return (
    <div className="grid max-w-xl gap-4">
      <PageHeader title="Clock in / out" description={shift ? `Today's shift: ${shift.name} (${shift.start}–${shift.end})` : "You are not rostered today."} />
      <Section>
        {!t ? (
          <ActionForm action={clockAction}>
            <input type="hidden" name="kind" value="in" />
            <SubmitButton size="lg" className="h-14 w-full text-lg" data-testid="clock-in">
              Clock in
            </SubmitButton>
          </ActionForm>
        ) : !t.clockOut ? (
          <div className="grid gap-3">
            <p className="text-sm">
              Clocked in at <b>{istTime(t.clockIn)}</b>
              {t.lateMin ? ` (${t.lateMin} min late)` : ""}.
            </p>
            <ActionForm action={clockAction}>
              <input type="hidden" name="kind" value="out" />
              <SubmitButton size="lg" variant="outline" className="h-14 w-full text-lg">
                Clock out
              </SubmitButton>
            </ActionForm>
          </div>
        ) : (
          <p className="text-sm">
            Today: {istTime(t.clockIn)}–{istTime(t.clockOut)} ({((t.clockOut.getTime() - t.clockIn.getTime()) / 3600_000).toFixed(1)} h). See you tomorrow!
          </p>
        )}
      </Section>
      <Section title="My last 14 days">
        <ul className="divide-y text-sm">
          {mine.map((a) => (
            <li key={a.id} className="flex justify-between py-1">
              <span>{fmtDate(a.date)}</span>
              <span className="tabular">
                {istTime(a.clockIn)}–{a.clockOut ? istTime(a.clockOut) : "…"} {a.lateMin ? <b className="text-amber-700">late {a.lateMin}m</b> : null}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
