import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/* Dashboard primitives. One type scale (11 label / 13 body / 15 section / 24 KPI / 20 page) and one card style. */

export const LABEL = "text-[11px] font-medium uppercase tracking-[0.06em] text-stone-600";

export function DCard({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("min-w-0 rounded-xl border border-stone-200 bg-white p-4", className)} {...p} />;
}

export function SectionTitle({ children, meta }: { children: React.ReactNode; meta?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 className="text-[15px] font-semibold text-stone-900">{children}</h2>
      {meta && <span className={LABEL}>{meta}</span>}
    </div>
  );
}

export type Tone = "good" | "bad" | "warn" | "muted";
const toneCls: Record<Tone, string> = { good: "text-emerald-700", bad: "text-red-700", warn: "text-amber-800", muted: "text-stone-600" };

export function KpiCard({ label, icon: Icon, value, context, tone = "muted", href, testId }: { label: string; icon: LucideIcon; value: React.ReactNode; context?: React.ReactNode; tone?: Tone; href?: string; testId?: string }) {
  const inner = (
    <DCard data-testid={testId} className={cn("h-full", href && "transition-colors hover:bg-stone-50")}>
      <div className="flex items-center justify-between">
        <p className={LABEL}>{label}</p>
        <Icon className="h-4 w-4 text-stone-500" aria-hidden />
      </div>
      <p className="mt-2 text-[26px] font-semibold leading-none tabular-nums text-stone-900">{value}</p>
      {context && <p className={cn("mt-2 text-[13px]", toneCls[tone])}>{context}</p>}
    </DCard>
  );
  return href ? <Link prefetch={false} href={href} className="block rounded-xl">{inner}</Link> : inner;
}

/** Line chart with axes, gridlines, faint area fill and the last point marked. Server-rendered SVG, no JS. */
function TrendSvg({ points, label, format, W, H, className }: { points: { x: string; y: number }[]; label: string; format: (n: number) => string; W: number; H: number; className: string }) {
  const L = 36, R = 12, T = 12, B = 26;
  const maxRaw = Math.max(1, ...points.map((p) => p.y));
  const step = maxRaw <= 4 ? 1 : Math.ceil(maxRaw / 4);
  const max = step * Math.ceil(maxRaw / step);
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  const n = points.length;
  const px = (i: number) => L + (n === 1 ? 0 : (i * (W - L - R)) / (n - 1));
  const py = (v: number) => T + (H - T - B) * (1 - v / max);
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${px(i).toFixed(1)},${py(p.y).toFixed(1)}`).join(" ");
  const area = `${line} L${px(n - 1).toFixed(1)},${py(0)} L${px(0).toFixed(1)},${py(0)} Z`;
  const every = Math.max(1, Math.ceil(n / (W > 400 ? 7 : 4)));
  const last = points[n - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${points.map((p) => `${p.x} ${format(p.y)}`).join(", ")}`} className={className}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={py(t)} y2={py(t)} stroke="#e7e5e4" strokeWidth="1" />
          <text x={L - 6} y={py(t) + 4} textAnchor="end" fontSize="11" fill="#57534e">{format(t)}</text>
        </g>
      ))}
      <path d={area} fill="var(--brand)" fillOpacity="0.08" />
      <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinejoin="round" />
      {points.map((p, i) => (n - 1 - i) % every === 0 && (
        <text key={p.x} x={px(i)} y={H - 8} textAnchor={i === n - 1 ? "end" : "middle"} fontSize="11" fill="#57534e">{p.x}</text>
      ))}
      <circle cx={px(n - 1)} cy={py(last.y)} r="4" fill="var(--brand)" stroke="#fff" strokeWidth="2" />
    </svg>
  );
}

export function TrendChart({ points, label, format = (n: number) => String(n) }: { points: { x: string; y: number }[]; label: string; format?: (n: number) => string }) {
  return (
    <>
      <TrendSvg points={points} label={label} format={format} W={640} H={200} className="hidden h-auto w-full sm:block" />
      <TrendSvg points={points} label={label} format={format} W={340} H={200} className="h-auto w-full sm:hidden" />
    </>
  );
}

export type AttentionRow = { key: string; label: React.ReactNode; meta?: React.ReactNode; href: string; bad?: boolean };

export function AttentionList({ rows }: { rows: AttentionRow[] }) {
  if (rows.length === 0) return <p className="py-6 text-center text-[13px] text-stone-600">Nothing needs attention right now.</p>;
  return (
    <ul className="divide-y divide-stone-100">
      {rows.map((r) => (
        <li key={r.key}>
          <Link prefetch={false} href={r.href} className="flex items-center gap-3 py-2.5 text-[13px] text-stone-900 hover:bg-stone-50">
            <span aria-hidden className="h-3.5 w-3.5 shrink-0 rounded border border-stone-400" />
            <span className="min-w-0 flex-1 truncate">{r.label}</span>
            {r.meta && <span className={cn("shrink-0 text-right", r.bad ? "font-medium text-red-700" : "text-stone-600")}>{r.meta}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function QuickLinks({ links }: { links: { href: string; label: string }[] }) {
  if (links.length === 0) return null;
  return (
    <nav aria-label="Quick links" className="flex flex-wrap items-center gap-2">
      <span className={cn(LABEL, "mr-1")}>Quick links</span>
      {links.map((l) => (
        <Link key={l.href} prefetch={false} href={l.href} className="inline-flex h-8 items-center rounded-md border border-stone-300 bg-white px-2.5 text-[13px] text-stone-800 hover:bg-stone-50">
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

/** Collapsed-by-default secondary section with a one-line summary. */
export function Fold({ title, summary, children }: { title: string; summary: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-xl border border-stone-200 bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-2 p-4 text-[13px] text-stone-900 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 text-stone-500 transition-transform group-open:rotate-90" aria-hidden />
        <span className="font-semibold">{title}</span>
        <span className="text-stone-600">· {summary}</span>
      </summary>
      <div className="border-t border-stone-100 px-4 pb-2">{children}</div>
    </details>
  );
}

export function ActionBar({ title, subtitle, secondary, primary }: { title: string; subtitle?: string; secondary?: React.ReactNode; primary?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold text-stone-900">{title}</h1>
        {subtitle && <p className={cn(LABEL, "mt-1")}>{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {secondary}
        {primary}
      </div>
    </div>
  );
}

export const secondaryBtn = "inline-flex h-9 items-center rounded-md border border-stone-300 bg-white px-3 text-[13px] font-medium text-stone-800 hover:bg-stone-50";
export const primaryBtn = "inline-flex h-9 items-center rounded-md bg-[var(--brand)] px-3.5 text-[13px] font-medium text-white hover:brightness-110";

/** Primary CTA link; the concrete stake appears on hover and keyboard focus (and is announced as its description). */
export function StakeLink({ href, label, stake, id }: { href: string; label: string; stake?: string | null; id: string }) {
  if (!stake) return <Link href={href} prefetch={false} className={primaryBtn}>{label}</Link>;
  const tip = `${id}-stake`;
  return (
    <span className="group relative inline-flex">
      <Link href={href} prefetch={false} className={primaryBtn} aria-describedby={tip} data-testid="primary-cta">{label}</Link>
      <span id={tip} role="tooltip" data-testid="primary-cta-stake" className="pointer-events-none invisible absolute right-0 top-full z-20 mt-1 whitespace-nowrap rounded-md bg-stone-900 px-2.5 py-1.5 text-[12px] font-medium text-white shadow-md group-focus-within:visible group-hover:visible">
        {label} · {stake}
      </span>
    </span>
  );
}
