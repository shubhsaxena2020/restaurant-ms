"use client";

import { Command } from "cmdk";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

export type PaletteItem = { id: string; label: string; href: string; key?: string };
export type PaletteGroup = { heading: string; items: PaletteItem[] };

/** Ctrl/⌘+K command palette (cmdk). Groups are built on the server from the user's role, so it never offers a page the role cannot open. */
export function CommandPalette({ groups }: { groups: PaletteGroup[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const opener = useRef<HTMLElement | null>(null);

  // Remember what had focus when the palette opened; give it back on close (unless a navigation removed it).
  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const el = opener.current;
      opener.current = null;
      requestAnimationFrame(() => {
        if (el?.isConnected) el.focus();
      });
    };
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const go = useCallback(
    (href: string) => {
      setOpen(false);
      setQ("");
      router.push(href);
    },
    [router],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (q !== "" || e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return;
    const hit = groups.flatMap((g) => g.items).find((i) => i.key === e.key.toLowerCase());
    if (hit) {
      e.preventDefault();
      go(hit.href);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="no-print inline-flex h-8 items-center gap-2 rounded-md border border-stone-300 bg-white px-2.5 text-[13px] text-stone-600 hover:bg-stone-50"
      >
        <Search className="h-3.5 w-3.5" aria-hidden />
        <span className="sr-only">Open command palette:</span>
        <span className="hidden sm:inline">Search</span>
        <kbd className="hidden rounded border border-stone-200 px-1 font-mono sm:inline text-[11px] text-stone-600">Ctrl K</kbd>
      </button>
      <Command.Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setQ("");
        }}
        label="Command palette"
        onKeyDown={onKeyDown}
        overlayClassName="fixed inset-0 z-50 bg-stone-900/40"
        contentClassName="fixed left-1/2 top-[15%] z-50 w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-xl border border-stone-200 bg-white"
      >
        <Command.Input value={q} onValueChange={setQ} placeholder="Search pages and actions…" className="h-12 w-full border-b border-stone-200 px-4 text-sm text-stone-900 outline-none placeholder:text-stone-500" />
        <Command.List className="max-h-80 overflow-y-auto p-2 text-sm">
          <Command.Empty className="px-3 py-6 text-center text-[13px] text-stone-600">No results.</Command.Empty>
          {groups.map((g) => (
            <Command.Group key={g.heading} heading={g.heading} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.06em] [&_[cmdk-group-heading]]:text-stone-600">
              {g.items.map((i) => (
                <Command.Item key={i.id} value={`${g.heading} ${i.label}`} onSelect={() => go(i.href)} className="flex h-9 cursor-pointer items-center justify-between rounded-md px-2 text-[13px] text-stone-800 data-[selected=true]:bg-stone-100">
                  {i.label}
                  {i.key && q === "" && <kbd className="rounded border border-stone-200 px-1.5 font-mono text-[11px] uppercase text-stone-600">{i.key}</kbd>}
                </Command.Item>
              ))}
            </Command.Group>
          ))}
        </Command.List>
      </Command.Dialog>
    </>
  );
}
