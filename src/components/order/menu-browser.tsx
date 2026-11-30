"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { FoodMark } from "@/components/kit";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Catalog, CatalogItem } from "@/server/views";
import { useHydrated } from "@/components/use-hydrated";

/** Category chips + search + item tiles. `/` focuses search; Enter adds the first match. */
export function MenuBrowser({ catalog, onPick, compact = false }: { catalog: Catalog; onPick: (item: CatalogItem) => void; compact?: boolean }) {
  const hydrated = useHydrated();
  const [cat, setCat] = React.useState<string>("all");
  const [q, setQ] = React.useState("");
  const [veg, setVeg] = React.useState(false);
  const searchRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const query = q.trim().toLowerCase();
  const items = catalog.items.filter((i) => (cat === "all" || i.categoryId === cat) && (!veg || i.foodType === "veg") && (!query || i.name.toLowerCase().includes(query) || i.code.toLowerCase() === query || i.code.toLowerCase().startsWith(query)));

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex items-center gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Search menu</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-stone-400" />
          <input
            ref={searchRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && items[0]) {
                onPick(items[0]);
                setQ("");
              }
            }}
            placeholder={compact ? "Search dish or code" : "Search dish or code (press / to focus, Enter adds first)"}
            className="h-10 w-full rounded-lg border bg-white pr-3 pl-8 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]/40"
            data-testid="menu-search"
          />
        </label>
        <button type="button" onClick={() => setVeg((v) => !v)} aria-pressed={veg} className={cn("flex h-10 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium", veg ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "bg-white text-stone-600")}>
          <FoodMark type="veg" /> Veg
        </button>
      </div>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Menu categories">
        {[{ id: "all", name: "All" }, ...catalog.categories].map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={cat === c.id}
            onClick={() => setCat(c.id)}
            className={cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap", cat === c.id ? "border-stone-900 bg-stone-900 text-white" : "bg-white text-stone-700 hover:bg-stone-50")}
          >
            {c.name}
          </button>
        ))}
      </div>
      <div className={cn("grid content-start gap-2 overflow-y-auto pb-2", compact ? "grid-cols-1" : "grid-cols-[repeat(auto-fill,minmax(160px,1fr))]")} data-testid="menu-items">
        {items.map((it) => (
          <button
            key={it.id}
            type="button"
            disabled={!it.available || !hydrated}
            onClick={() => onPick(it)}
            className={cn(
              "flex items-start gap-2 rounded-lg border bg-white p-2.5 text-left transition hover:border-[var(--brand)] hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-50",
              compact && "items-center py-3",
            )}
            data-testid="menu-item"
            aria-label={`Add ${it.name}`}
          >
            <FoodMark type={it.foodType} className="mt-0.5" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm leading-tight font-medium text-stone-900">{it.name}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {it.variants.length ? it.variants.map((v) => `${v.name} ${formatINR(v.price)}`).join(" · ") : formatINR(it.price)}
                {!it.available && " · out of stock"}
              </span>
            </span>
            {!compact && <span className="font-mono text-[10px] text-stone-400">{it.code}</span>}
          </button>
        ))}
        {!items.length && <p className="col-span-full py-6 text-center text-sm text-muted-foreground">No dishes match.</p>}
      </div>
    </div>
  );
}
