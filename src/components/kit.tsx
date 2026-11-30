import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatINR } from "@/lib/money";

export function PageHeader({ title, description, actions, back }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-1 inline-block text-sm text-muted-foreground hover:text-foreground">
            ← {back.label}
          </Link>
        )}
        <h1 className="truncate text-2xl font-semibold tracking-tight text-stone-900">{title}</h1>
        {description && <div className="mt-1 text-sm text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Section({ title, description, actions, children, className, bodyClassName, id }: { title?: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string; id?: string }) {
  return (
    <section id={id} className={cn("rounded-xl border bg-white shadow-xs", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-stone-900">{title}</h2>}
            {description && <div className="text-xs text-muted-foreground">{description}</div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function StatCard({ label, value, sub, icon: Icon, href, tone = "default", testId }: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: LucideIcon; href?: string; tone?: "default" | "warn" | "good" | "bad"; testId?: string }) {
  const body = (
    <div className={cn("group h-full rounded-xl border bg-white p-4 shadow-xs transition", href && "hover:border-stone-300 hover:shadow-sm")} data-testid={testId}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
        {Icon && (
          <span className={cn("flex size-8 items-center justify-center rounded-lg", tone === "warn" ? "bg-amber-50 text-amber-700" : tone === "good" ? "bg-emerald-50 text-emerald-700" : tone === "bad" ? "bg-red-50 text-red-700" : "bg-stone-100 text-stone-700")}>
            <Icon className="size-4" aria-hidden />
          </span>
        )}
      </div>
      <p className="tabular mt-2 text-2xl font-semibold tracking-tight text-stone-900">{value}</p>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
  return href ? (
    <Link href={href} className="block focus-visible:outline-none">
      {body}
    </Link>
  ) : (
    body
  );
}

export function EmptyState({ title, description, action, icon: Icon }: { title: string; description?: string; action?: React.ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-white/60 px-6 py-10 text-center">
      {Icon && <Icon className="mb-2 size-8 text-stone-400" aria-hidden />}
      <p className="text-sm font-medium text-stone-800">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const GOOD = "bg-emerald-50 text-emerald-700 border-emerald-200";
const WARN = "bg-amber-50 text-amber-800 border-amber-200";
const BAD = "bg-red-50 text-red-700 border-red-200";
const INFO = "bg-sky-50 text-sky-700 border-sky-200";
const MUTED = "bg-stone-100 text-stone-600 border-stone-200";
const TONES: Record<string, string> = {
  settled: GOOD, paid: GOOD, ready: GOOD, served: GOOD, seated: GOOD, accepted: GOOD, delivered: GOOD, free: GOOD, ok: GOOD, star: GOOD, active: GOOD, present: GOOD,
  open: INFO, sent: INFO, booked: INFO, new: INFO, placed: INFO, pending: INFO, preparing: WARN, picked_up: INFO, notified: WARN, puzzle: INFO,
  billed: WARN, waiting: WARN, low: WARN, plowhorse: WARN, late: WARN, cleaning: WARN, medium: WARN,
  void: BAD, cancelled: MUTED, rejected: BAD, auto_rejected: BAD, no_show: BAD, negative: BAD, dog: BAD, high: BAD, merged: MUTED, left: MUTED, done: MUTED, inactive: MUTED,
};
const LABELS: Record<string, string> = { no_show: "No-show", auto_rejected: "Auto-rejected", picked_up: "Picked up", dine_in: "Dine-in", eco_9_5: "GST u/s 9(5)" };

export function StatusBadge({ status, label, className }: { status: string; label?: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn("font-medium capitalize", TONES[status] ?? "bg-stone-50 text-stone-700", className)} data-status={status}>
      {label ?? LABELS[status] ?? status.replace(/_/g, " ")}
    </Badge>
  );
}

export function Money({ paise, className }: { paise: number; className?: string }) {
  return <span className={cn("tabular", className)}>{formatINR(paise)}</span>;
}

export function KV({ items, className }: { items: [React.ReactNode, React.ReactNode][]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2", className)}>
      {items.map(([k, v], i) => (
        <div key={i} className="flex justify-between gap-3 border-b border-dashed border-stone-100 py-1.5 sm:block sm:border-0 sm:py-0">
          <dt className="text-muted-foreground sm:text-xs">{k}</dt>
          <dd className="text-right font-medium text-stone-900 sm:text-left">{v || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** FSSAI-style veg / non-veg / egg mark (square with a dot). */
export function FoodMark({ type, className }: { type: string; className?: string }) {
  const color = type === "veg" ? "#15803d" : type === "egg" ? "#ca8a04" : "#b91c1c";
  const label = type === "veg" ? "Veg" : type === "egg" ? "Contains egg" : "Non-veg";
  return (
    <span className={cn("inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] bg-white", className)} style={{ borderColor: color }} title={label} aria-label={label} role="img">
      <span className="size-1.5 rounded-full" style={{ background: color }} />
    </span>
  );
}

export function DemoTag() {
  return (
    <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-amber-800" title="Fictional demo record">
      DEMO
    </span>
  );
}

/** Small explanatory callout used by AI screens ("which engine produced this"). */
export function EngineNote({ engine, children }: { engine: "rules" | "llm"; children?: React.ReactNode }) {
  return (
    <p className={cn("rounded-lg border px-3 py-2 text-xs", engine === "llm" ? "border-violet-200 bg-violet-50 text-violet-800" : "border-sky-200 bg-sky-50 text-sky-900")} data-testid="engine-note">
      {children ??
        (engine === "llm"
          ? "Drafted by the configured AI model from aggregated figures only. Review before using."
          : "No AI model is configured, so this uses the built-in statistical engine (works offline, no cost).")}
    </p>
  );
}

export const ORDER_TYPE_LABEL: Record<string, string> = { dine_in: "Dine-in", takeaway: "Takeaway", delivery: "Delivery", online: "Online" };
export const SOURCE_LABEL: Record<string, string> = { pos: "POS", captain: "Captain", qr: "QR", swiggy: "Swiggy", zomato: "Zomato", phone: "Phone" };
export const MODE_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", wallet: "Wallet", online: "Online (aggregator)", due: "On account" };
