"use client";

import * as React from "react";
import Link from "next/link";
import { Maximize2, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { KdsTicket } from "@/server/kitchen";
import { bumpAction, recallAction } from "@/actions/online";
import { useHydrated } from "@/components/use-hydrated";

const TYPE: Record<string, string> = { dine_in: "Dine-in", takeaway: "Takeaway", delivery: "Delivery", online: "Online" };

function beep() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.value = 0.15;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.25);
  } catch {}
}

/**
 * Kitchen display: one card per KOT with a running timer (amber after the warning time, red when
 * late). Tap Start → Ready. Polls every 4 s; beeps on new tickets. Cancel tickets show in red.
 */
export function KdsBoard({ stations, warnMin, lateMin, outletName, userName, backOffice }: { stations: { code: string; name: string }[]; warnMin: number; lateMin: number; outletName: string; userName: string; backOffice: boolean }) {
  const [station, setStation] = React.useState<string>("");
  const [data, setData] = React.useState<{ live: KdsTicket[]; done: KdsTicket[] } | null>(null);
  const [offline, setOffline] = React.useState(false);
  const [sound, setSound] = React.useState(true);
  const [now, setNow] = React.useState(() => Date.now());
  const seen = React.useRef<Set<string> | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const hydrated = useHydrated();

  React.useEffect(() => {
    try {
      const s = localStorage.getItem("rms-kds-station");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the station is remembered per screen (localStorage)
      if (s !== null) setStation(s);
    } catch {}
  }, []);

  const load = React.useCallback(async () => {
    try {
      const r = await fetch(`/api/kds${station ? `?station=${station}` : ""}`, { cache: "no-store" });
      if (r.status === 401) {
        window.location.assign(`${window.location.origin}/login?next=/kds`);
        return;
      }
      const j = (await r.json()) as { live: KdsTicket[]; done: KdsTicket[] };
      const ids = new Set(j.live.map((t) => t.id));
      if (seen.current && sound && j.live.some((t) => !seen.current!.has(t.id))) beep();
      seen.current = ids;
      setData(j);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, [station, sound]);

  React.useEffect(() => {
    seen.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch; state updates happen after the network call
    load();
    const t = setInterval(load, 4000);
    const c = setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      clearInterval(t);
      clearInterval(c);
    };
  }, [load]);

  const bump = async (id: string) => {
    setBusy(id);
    const r = await bumpAction({ kotId: id }).catch(() => null);
    setBusy(null);
    if (!r || r.error) toast.error(r?.error ?? "Network problem");
    load();
  };
  const recall = async (id: string) => {
    const r = await recallAction({ kotId: id }).catch(() => null);
    if (!r || r.error) toast.error(r?.error ?? "Network problem");
    load();
  };

  // All-day count: how many of each dish are still to cook on this screen.
  const allDay = new Map<string, number>();
  for (const t of data?.live ?? []) if (t.kind === "new") for (const i of t.items) if (i.status !== "cancelled") allDay.set(i.name + (i.variant ? ` (${i.variant})` : ""), (allDay.get(i.name + (i.variant ? ` (${i.variant})` : "")) ?? 0) + i.qty);

  return (
    <div className="min-h-screen bg-stone-900 text-stone-100">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-stone-700 bg-stone-950 px-3 py-2">
        <p className="mr-2 text-sm font-semibold">
          KDS · {outletName} <span className="font-normal text-stone-400">· {userName}</span>
        </p>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Station">
          {[{ code: "", name: "All stations" }, ...stations].map((s) => (
            <button
              key={s.code}
              role="tab"
              aria-selected={station === s.code}
              onClick={() => {
                setStation(s.code);
                try {
                  localStorage.setItem("rms-kds-station", s.code);
                } catch {}
              }}
              className={cn("rounded-md px-2.5 py-1 text-xs font-medium", station === s.code ? "bg-amber-500 text-stone-950" : "bg-stone-800 text-stone-300")}
            >
              {s.name}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2 text-xs">
          {offline && <span className="rounded bg-red-600 px-2 py-0.5 font-semibold">Offline: retrying…</span>}
          <span className="text-stone-400">{data ? `${data.live.length} open` : "Loading…"}</span>
          <button onClick={() => setSound((s) => !s)} className="rounded p-1.5 hover:bg-stone-800" aria-label={sound ? "Mute new-ticket sound" : "Turn on new-ticket sound"}>
            {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
          </button>
          <button onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})} className="rounded p-1.5 hover:bg-stone-800" aria-label="Full screen">
            <Maximize2 className="size-4" />
          </button>
          {backOffice && (
            <Link href="/dashboard" className="rounded px-2 py-1 hover:bg-stone-800">
              Back office
            </Link>
          )}
        </div>
      </header>
      <div className="grid gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="grid content-start gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" data-testid="kds-tickets">
          {data?.live.map((t) => {
            const mins = Math.floor((now - new Date(t.createdAt).getTime()) / 60000);
            const tone = t.kind === "cancel" ? "border-red-500 bg-red-950" : mins >= lateMin ? "border-red-500 bg-stone-800" : mins >= warnMin ? "border-amber-400 bg-stone-800" : "border-stone-600 bg-stone-800";
            return (
              <article key={t.id} className={cn("flex flex-col rounded-xl border-2", tone)} data-testid="kds-ticket" data-kot={t.number}>
                <div className="flex items-center justify-between border-b border-stone-700 px-3 py-2">
                  <div>
                    <p className="text-lg font-bold">
                      {t.kind === "cancel" ? "CANCEL " : ""}KOT #{t.number}
                    </p>
                    <p className="text-xs text-stone-300">
                      {t.table ? `Table ${t.table}` : `${TYPE[t.orderType]} #${t.orderNo}`} · {t.stationCode}
                      {t.source === "swiggy" || t.source === "zomato" ? ` · ${t.source}` : ""}
                    </p>
                  </div>
                  <span className={cn("tabular rounded-md px-2 py-1 text-sm font-bold", mins >= lateMin ? "bg-red-600" : mins >= warnMin ? "bg-amber-500 text-stone-950" : "bg-stone-700")}>{mins}m</span>
                </div>
                <ul className="flex-1 space-y-1 px-3 py-2">
                  {t.items.map((i) => (
                    <li key={i.id} className={cn("text-base", i.status === "cancelled" && t.kind === "new" && "text-stone-500 line-through")}>
                      <b>{i.qty} ×</b> {i.name}
                      {i.variant && <span className="text-amber-300"> ({i.variant})</span>}
                      {(i.addons.length > 0 || i.notes) && <p className="pl-5 text-xs text-amber-200">{[...i.addons, i.notes].filter(Boolean).join(" · ")}</p>}
                    </li>
                  ))}
                </ul>
                <button
                  onClick={() => bump(t.id)}
                  disabled={busy === t.id || !hydrated}
                  className={cn("m-2 rounded-lg py-3 text-base font-bold disabled:opacity-60", t.kind === "cancel" ? "bg-red-600" : t.status === "new" ? "bg-sky-600" : "bg-emerald-600")}
                  data-testid="kds-bump"
                >
                  {t.kind === "cancel" ? "Acknowledge" : t.status === "new" ? "Start cooking" : "Ready ✓"}
                </button>
              </article>
            );
          })}
          {data && !data.live.length && <p className="col-span-full py-16 text-center text-stone-400">No open tickets. New KOTs appear here automatically.</p>}
        </div>
        <aside className="grid content-start gap-3">
          <section className="rounded-xl border border-stone-700 p-3">
            <h2 className="mb-2 text-xs font-semibold tracking-wide text-stone-400 uppercase">All-day count</h2>
            <ul className="space-y-0.5 text-sm">
              {[...allDay].sort((a, b) => b[1] - a[1]).map(([n, q]) => (
                <li key={n} className="flex justify-between gap-2">
                  <span className="truncate">{n}</span>
                  <b>{q}</b>
                </li>
              ))}
              {!allDay.size && <li className="text-stone-500">Nothing pending</li>}
            </ul>
          </section>
          <section className="rounded-xl border border-stone-700 p-3">
            <h2 className="mb-2 text-xs font-semibold tracking-wide text-stone-400 uppercase">Recently ready</h2>
            <ul className="space-y-1 text-sm">
              {data?.done.map((t) => (
                <li key={t.id} className="flex items-center justify-between">
                  <span>
                    #{t.number} {t.table ? `· ${t.table}` : ""}
                  </span>
                  <button onClick={() => recall(t.id)} className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-stone-300 hover:bg-stone-800" aria-label={`Recall KOT ${t.number}`}>
                    <RotateCcw className="size-3" /> Recall
                  </button>
                </li>
              ))}
              {!data?.done.length && <li className="text-stone-500">None yet</li>}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
