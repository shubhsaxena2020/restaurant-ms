import type { Metadata } from "next";
import { and, asc, gte, lte } from "drizzle-orm";
import { getDb } from "@/db";
import { attendance, outlets, roster, ROLES, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { PERMISSIONS, ROLE_LABEL } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import { addDays, fmtDateTime, istTime, todayIST, WEEKDAYS, weekday } from "@/lib/time";
import { PageHeader, Section, StatusBadge } from "@/components/kit";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/form";
import { RosterCell } from "@/components/roster-cell";
import { resetPasswordAction, staffAction } from "@/actions/backoffice";

export const metadata: Metadata = { title: "Staff & attendance" };

export default async function StaffPage() {
  const user = await requirePage("staff.manage");
  const db = await getDb();
  const today = todayIST();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const past = Array.from({ length: 7 }, (_, i) => addDays(today, -6 + i));
  const [staff, outs, ros, att, cfg] = await Promise.all([
    db.select().from(users).orderBy(asc(users.role), asc(users.name)),
    db.select({ id: outlets.id, name: outlets.name }).from(outlets),
    db.select().from(roster).where(and(gte(roster.date, today), lte(roster.date, days[6]))),
    db.select().from(attendance).where(gte(attendance.date, past[0])),
    getSettings(db, ["shifts", "ops"]),
  ]);
  const outletName = new Map(outs.map((o) => [o.id, o.name]));
  const roleOpts = ROLES.filter((r) => user.role === "owner" || r !== "owner").map((r) => ({ value: r, label: ROLE_LABEL[r] }));
  const outletOpts = [{ value: "", label: "All outlets" }, ...outs.map((o) => ({ value: o.id, label: o.name }))];
  return (
    <div className="grid gap-4">
      <PageHeader title="Staff & attendance" description="Logins, roles, weekly roster and attendance (late marks use the rostered shift start plus the grace minutes in Settings)." />
      <Section title={`Team (${staff.length})`} bodyClassName="p-0">
        <div className="overflow-x-auto" tabIndex={0}>
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Outlet</th>
                <th className="px-3 py-2">Login</th>
                <th className="px-3 py-2">Today</th>
                <th className="px-3 py-2">Last sign-in</th>
                <th className="px-3 py-2">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {staff.map((s) => {
                const a = att.find((x) => x.userId === s.id && x.date === today);
                return (
                  <tr key={s.id} className={s.active ? "" : "opacity-50"}>
                    <td className="px-3 py-1.5 font-medium">{s.name}</td>
                    <td className="px-3 py-1.5">{ROLE_LABEL[s.role]}</td>
                    <td className="px-3 py-1.5 text-xs">{s.outletId ? outletName.get(s.outletId) : "All"}</td>
                    <td className="px-3 py-1.5 text-xs">{s.email ?? s.phone}</td>
                    <td className="px-3 py-1.5 text-xs">{a ? `${istTime(a.clockIn)}${a.clockOut ? `–${istTime(a.clockOut)}` : " (in)"}${a.lateMin ? ` · late ${a.lateMin}m` : ""}` : "—"}</td>
                    <td className="px-3 py-1.5 text-xs">{fmtDateTime(s.lastLoginAt)}</td>
                    <td className="px-3 py-1.5">
                      {(user.role === "owner" || s.role !== "owner") && (
                        <details>
                          <summary className="cursor-pointer text-xs underline">Edit</summary>
                          <ActionForm action={staffAction} className="mt-2 grid w-72 gap-2">
                            <input type="hidden" name="id" value={s.id} />
                            <Field label="Name" name="name" defaultValue={s.name} required />
                            <Field label="Email" name="email" defaultValue={s.email ?? ""} />
                            <Field label="Mobile" name="phone" defaultValue={s.phone ?? ""} />
                            <SelectField label="Role" name="role" defaultValue={s.role} options={roleOpts} />
                            <SelectField label="Outlet" name="outletId" defaultValue={s.outletId ?? ""} options={outletOpts} />
                            <label className="flex items-center gap-2 text-sm">
                              <input type="checkbox" name="active" defaultChecked={s.active} /> Active
                            </label>
                            <SubmitButton size="sm">Save</SubmitButton>
                          </ActionForm>
                          <ActionForm action={resetPasswordAction} className="mt-2 grid w-72 gap-2">
                            <input type="hidden" name="id" value={s.id} />
                            <Field label="New password" name="password" type="password" minLength={8} required />
                            <SubmitButton size="sm" variant="outline">
                              Reset password
                            </SubmitButton>
                          </ActionForm>
                        </details>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Roster: next 7 days" bodyClassName="p-0">
        <div className="overflow-x-auto" tabIndex={0}>
          <table className="w-full text-xs">
            <thead className="bg-stone-50 text-left text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Staff</th>
                {days.map((d) => (
                  <th key={d} className="px-2 py-2">
                    {WEEKDAYS[weekday(d)]} {d.slice(8)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {staff
                .filter((s) => s.active && s.role !== "owner")
                .map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-1 font-medium whitespace-nowrap">{s.name}</td>
                    {days.map((d) => (
                      <td key={d} className="px-1 py-1">
                        <RosterCell userId={s.id} date={d} value={ros.find((r) => r.userId === s.id && r.date === d)?.shiftId ?? ""} shifts={cfg.shifts.map((x) => ({ id: x.id, name: x.name }))} />
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Attendance: last 7 days" description="✓ on time · L late · — absent / off" bodyClassName="p-0">
        <div className="overflow-x-auto" tabIndex={0}>
          <table className="w-full text-xs">
            <thead className="bg-stone-50 text-left text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Staff</th>
                {past.map((d) => (
                  <th key={d} className="px-2 py-2">
                    {WEEKDAYS[weekday(d)]} {d.slice(8)}
                  </th>
                ))}
                <th className="px-2 py-2">Hours</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {staff
                .filter((s) => s.role !== "owner")
                .map((s) => {
                  const mine = att.filter((a) => a.userId === s.id);
                  const hours = mine.reduce((t, a) => t + (a.clockOut ? (a.clockOut.getTime() - a.clockIn.getTime()) / 3600_000 : 0), 0);
                  return (
                    <tr key={s.id}>
                      <td className="px-3 py-1 font-medium whitespace-nowrap">{s.name}</td>
                      {past.map((d) => {
                        const a = mine.find((x) => x.date === d);
                        return (
                          <td key={d} className={`px-2 py-1 ${a?.lateMin ? "font-semibold text-amber-700" : a ? "text-emerald-700" : "text-stone-400"}`} title={a ? `${istTime(a.clockIn)}–${a.clockOut ? istTime(a.clockOut) : "…"}` : undefined}>
                            {a ? (a.lateMin ? `L${a.lateMin}` : "✓") : "—"}
                          </td>
                        );
                      })}
                      <td className="px-2 py-1 tabular">{hours.toFixed(1)}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Add staff">
          <ActionForm action={staffAction} className="grid gap-2 sm:grid-cols-2" resetOnSuccess>
            <Field label="Name" name="name" required />
            <Field label="Mobile (sign-in)" name="phone" inputMode="tel" />
            <Field label="Email (optional)" name="email" />
            <Field label="Temporary password" name="password" type="password" minLength={8} required />
            <SelectField label="Role" name="role" defaultValue="captain" options={roleOpts} />
            <SelectField label="Outlet" name="outletId" options={outletOpts} />
            <SubmitButton size="sm" className="justify-self-start">
              Add staff
            </SubmitButton>
          </ActionForm>
        </Section>
        <Section title="What each role can do">
          <div className="max-h-80 overflow-auto" tabIndex={0} role="region" aria-label="Role permissions table">
            <table className="w-full text-[11px]">
              <thead className="sticky top-0 bg-white text-left text-muted-foreground">
                <tr>
                  <th className="py-1 pr-2">Permission</th>
                  {ROLES.map((r) => (
                    <th key={r} className="px-1 py-1">
                      {ROLE_LABEL[r]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(PERMISSIONS).map(([p, roles]) => (
                  <tr key={p} className="border-t">
                    <td className="py-0.5 pr-2 font-mono">{p}</td>
                    {ROLES.map((r) => (
                      <td key={r} className="px-1 text-center">
                        {(roles as readonly string[]).includes(r) ? "✓" : ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </div>
      <p className="text-xs text-muted-foreground">
        <StatusBadge status="active" /> Changing a role or deactivating someone signs them out on every device.
      </p>
    </div>
  );
}
