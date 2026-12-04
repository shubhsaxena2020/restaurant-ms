"use client";

import * as React from "react";
import { toast } from "sonner";
import { rosterAction } from "@/actions/backoffice";

export function RosterCell({ userId, date, value, shifts }: { userId: string; date: string; value: string; shifts: { id: string; name: string }[] }) {
  const [v, setV] = React.useState(value);
  return (
    <select
      value={v}
      aria-label={`Shift on ${date}`}
      onChange={async (e) => {
        const next = e.target.value;
        setV(next);
        const r = await rosterAction({ userId, date, shiftId: next || null }).catch(() => null);
        if (!r || r.error) {
          setV(v);
          toast.error(r?.error ?? "Network problem");
        }
      }}
      className={`h-7 w-full rounded border px-1 ${v ? "bg-sky-50" : "bg-white text-stone-600"}`}
    >
      <option value="">Off</option>
      {shifts.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </select>
  );
}
