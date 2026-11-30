"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/form";
import { reservationStatusAction, seatReservationAction, seatWaitlistAction, waitlistStatusAction } from "@/actions/backoffice";
import { useAct } from "@/components/order/use-act";

/** Seat (opens the table's order), WhatsApp (free click-to-chat), no-show / left. */
export function GuestActions({ kind, id, tables, suggested, wa }: { kind: "reservation" | "waitlist"; id: string; tables: { id: string; name: string; seats: number }[]; suggested?: string | null; wa: string }) {
  const router = useRouter();
  const [act, pending] = useAct();
  const [table, setTable] = React.useState(suggested && tables.some((t) => t.id === suggested) ? suggested : (tables[0]?.id ?? ""));
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <a href={wa} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs text-emerald-700" onClick={() => kind === "waitlist" && act(waitlistStatusAction, { id, status: "notified" }, { quiet: true })}>
        <MessageCircle className="size-3.5" /> {kind === "waitlist" ? "Table ready" : "Confirm"}
      </a>
      <NativeSelect value={table} onChange={(e) => setTable(e.target.value)} className="h-7 w-24 text-xs" aria-label="Table">
        {tables.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} ({t.seats})
          </option>
        ))}
      </NativeSelect>
      <Button
        size="xs"
        disabled={pending || !table}
        onClick={async () => {
          const r = await act(kind === "reservation" ? seatReservationAction : seatWaitlistAction, { id, tableId: table });
          if (r?.ok && kind === "reservation" && (r.data as { orderId?: string })?.orderId) router.push(`/orders/${(r.data as { orderId: string }).orderId}`);
        }}
      >
        Seat
      </Button>
      <Button size="xs" variant="ghost" disabled={pending} onClick={() => (kind === "reservation" ? act(reservationStatusAction, { id, status: "no_show" }) : act(waitlistStatusAction, { id, status: "left" }))}>
        {kind === "reservation" ? "No-show" : "Left"}
      </Button>
    </span>
  );
}
