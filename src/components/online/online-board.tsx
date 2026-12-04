"use client";

import * as React from "react";
import { Bike, Check, ChefHat, QrCode, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/kit";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { AggItem } from "@/db/schema";
import { acceptAggAction, acceptQrAction, advanceAggAction, rejectAggAction, rejectQrAction, simulateOrderAction } from "@/actions/online";
import { ReasonDialog } from "@/components/order/reason-dialog";
import { useAct, useAutoRefresh } from "@/components/order/use-act";
import { useHydrated } from "@/components/use-hydrated";

type Agg = { id: string; platform: "swiggy" | "zomato"; externalId: string; status: string; items: AggItem[]; customerName: string; instructions: string; itemTotal: number; platformFee: number; acceptBy: string; prepMinutes: number; riderName: string; rejectReason: string; receivedAt: string; acceptedAt: string | null; readyAt: string | null; pickedAt: string | null };
type Qr = { id: string; table: string; status: string; guestName: string; createdAt: string; rejectReason: string; lines: string[] };

const PF: Record<string, string> = { swiggy: "bg-orange-700", zomato: "bg-red-600" };

export function OnlineBoard({ agg, qr, rejectReasons, canManage, canQr, platforms }: { agg: Agg[]; qr: Qr[]; rejectReasons: string[]; canManage: boolean; canQr: boolean; platforms: { swiggy: boolean; zomato: boolean } }) {
  const [act, actPending] = useAct();
  const hydrated = useHydrated();
  const pending = actPending || !hydrated;
  const [now, setNow] = React.useState(() => Date.now());
  const [rejectId, setRejectId] = React.useState<string | null>(null);
  const [rejectQr, setRejectQr] = React.useState<string | null>(null);
  const [prep, setPrep] = React.useState<Record<string, number>>({});
  useAutoRefresh(5_000);
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const columns: { key: string; title: string; match: string[] }[] = [
    { key: "new", title: "New: accept now", match: ["placed"] },
    { key: "kitchen", title: "Preparing", match: ["accepted"] },
    { key: "ready", title: "Food ready: waiting for rider", match: ["ready"] },
    { key: "done", title: "Picked up / done", match: ["picked_up", "delivered", "rejected", "auto_rejected", "cancelled"] },
  ];
  const pendingQr = qr.filter((q) => q.status === "pending");
  return (
    <div className="grid gap-4">
      {canManage && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-white p-3 text-sm">
          <span className="text-muted-foreground">Demo: generate an inbound order</span>
          {platforms.swiggy && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => act(simulateOrderAction, { platform: "swiggy" })} data-testid="simulate-swiggy">
              + Swiggy order
            </Button>
          )}
          {platforms.zomato && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => act(simulateOrderAction, { platform: "zomato" })} data-testid="simulate-zomato">
              + Zomato order
            </Button>
          )}
        </div>
      )}
      {(pendingQr.length > 0 || qr.length > 0) && (
        <section className="rounded-xl border bg-white">
          <h2 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
            <QrCode className="size-4" /> QR table orders {pendingQr.length > 0 && <span className="rounded-full bg-violet-600 px-2 text-xs text-white">{pendingQr.length} to confirm</span>}
          </h2>
          <ul className="divide-y" data-testid="qr-orders">
            {qr.slice(0, 10).map((q) => (
              <li key={q.id} className={cn("flex flex-wrap items-start gap-3 px-4 py-3 text-sm", q.status === "pending" && "bg-violet-50")}>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    Table {q.table} {q.guestName && <span className="font-normal text-muted-foreground">· {q.guestName}</span>} <span className="text-xs font-normal text-muted-foreground">· {Math.round((now - new Date(q.createdAt).getTime()) / 60000)} min ago</span>
                  </p>
                  <ul className="text-xs text-stone-700">
                    {q.lines.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                  {q.rejectReason && <p className="text-xs text-red-700">Declined: {q.rejectReason}</p>}
                </div>
                {q.status === "pending" && canQr ? (
                  <div className="flex gap-2">
                    <Button size="sm" disabled={pending} onClick={() => act(acceptQrAction, { id: q.id })} data-testid="accept-qr">
                      <Check /> Accept & send KOT
                    </Button>
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => setRejectQr(q.id)}>
                      <X /> Decline
                    </Button>
                  </div>
                ) : (
                  <StatusBadge status={q.status} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="grid gap-3 lg:grid-cols-4">
        {columns.map((c) => {
          const list = agg.filter((a) => c.match.includes(a.status));
          return (
            <section key={c.key} className="min-w-0 rounded-xl border bg-stone-50" data-testid={`agg-col-${c.key}`}>
              <h2 className="border-b bg-white px-3 py-2 text-sm font-semibold">
                {c.title} <span className="text-muted-foreground">({list.length})</span>
              </h2>
              <div className="grid gap-2 p-2">
                {list.slice(0, c.key === "done" ? 12 : 50).map((a) => {
                  const left = Math.max(0, Math.round((new Date(a.acceptBy).getTime() - now) / 1000));
                  const commission = a.platformFee;
                  return (
                    <article key={a.id} className={cn("rounded-lg border bg-white p-3 text-sm", a.status === "placed" && left < 60 && "border-red-400 attention")} data-testid="agg-order">
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-bold text-white uppercase", PF[a.platform])}>{a.platform}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">{a.externalId}</span>
                      </div>
                      <p className="mt-1 font-medium">{a.customerName || "Customer"}</p>
                      <ul className="mt-1 text-xs">
                        {a.items.map((i, k) => (
                          <li key={k}>
                            {i.qty} × {i.name}
                            {i.variant ? ` (${i.variant})` : ""}
                          </li>
                        ))}
                      </ul>
                      {a.instructions && <p className="mt-1 rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-900">“{a.instructions}”</p>}
                      <p className="mt-1 text-xs text-muted-foreground">
                        Items {formatINR(a.itemTotal)} · est. commission {formatINR(commission)} · net {formatINR(a.itemTotal - commission)}
                      </p>
                      {a.status === "placed" && (
                        <>
                          <p className={cn("mt-2 text-xs font-semibold", left < 60 ? "text-red-700" : "text-stone-700")} data-testid="accept-timer">
                            Auto-reject in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
                          </p>
                          {canManage && (
                            <div className="mt-2 grid gap-2">
                              <label className="flex items-center justify-between gap-2 text-xs">
                                Prep time
                                <select value={prep[a.id] ?? a.prepMinutes} onChange={(e) => setPrep((p) => ({ ...p, [a.id]: Number(e.target.value) }))} className="h-7 rounded border px-1">
                                  {[10, 15, 20, 25, 30, 40].map((m) => (
                                    <option key={m} value={m}>
                                      {m} min
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <div className="flex gap-2">
                                <Button size="sm" className="flex-1" disabled={pending || left <= 0} onClick={() => act(acceptAggAction, { id: a.id, prepMinutes: prep[a.id] ?? a.prepMinutes })} data-testid="accept-agg">
                                  <Check /> Accept
                                </Button>
                                <Button size="sm" variant="ghost" disabled={pending} onClick={() => setRejectId(a.id)}>
                                  Reject
                                </Button>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                      {a.status === "accepted" && (
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-xs text-muted-foreground">
                            <ChefHat className="mr-1 inline size-3" />
                            {a.acceptedAt ? `${Math.round((now - new Date(a.acceptedAt).getTime()) / 60000)} / ${a.prepMinutes} min` : ""}
                          </span>
                          <Button size="sm" disabled={pending} onClick={() => act(advanceAggAction, { id: a.id, to: "ready" })} data-testid="agg-ready">
                            Food ready
                          </Button>
                        </div>
                      )}
                      {a.status === "ready" && (
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-xs">
                            <Bike className="mr-1 inline size-3" />
                            {a.riderName || "Rider assigned"}
                          </span>
                          <Button size="sm" variant="outline" disabled={pending} onClick={() => act(advanceAggAction, { id: a.id, to: "picked_up" })} data-testid="agg-picked">
                            Handed over
                          </Button>
                        </div>
                      )}
                      {c.key === "done" && (
                        <div className="mt-2 flex items-center justify-between">
                          <StatusBadge status={a.status} />
                          {a.status === "picked_up" && (
                            <Button size="xs" variant="ghost" disabled={pending} onClick={() => act(advanceAggAction, { id: a.id, to: "delivered" })}>
                              Mark delivered
                            </Button>
                          )}
                        </div>
                      )}
                      {a.rejectReason && <p className="mt-1 text-xs text-red-700">{a.rejectReason}</p>}
                    </article>
                  );
                })}
                {!list.length && <p className="px-1 py-4 text-center text-xs text-muted-foreground">None</p>}
              </div>
            </section>
          );
        })}
      </div>
      <ReasonDialog open={Boolean(rejectId)} title="Reject order" description="Rejections hurt your platform rating. Prefer marking items out of stock in the menu." reasons={rejectReasons} confirmLabel="Reject" destructive onClose={() => setRejectId(null)} onConfirm={(r) => { const id = rejectId!; setRejectId(null); act(rejectAggAction, { id, reason: r }); }} />
      <ReasonDialog open={Boolean(rejectQr)} title="Decline QR order" reasons={["Duplicate order", "Item not available", "Table not seated", "Guest cancelled"]} confirmLabel="Decline" destructive onClose={() => setRejectQr(null)} onConfirm={(r) => { const id = rejectQr!; setRejectQr(null); act(rejectQrAction, { id, reason: r }); }} />
    </div>
  );
}
