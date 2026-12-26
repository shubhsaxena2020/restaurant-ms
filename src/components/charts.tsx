/** Lightweight server-rendered SVG charts (no client JS). */
import { cn } from "@/lib/utils";

type Point = { label: string; value: number };

export function BarChart({ data, height = 160, format = (v: number) => String(v), color = "var(--brand)", className, ariaLabel }: { data: Point[]; height?: number; format?: (v: number) => string; color?: string; className?: string; ariaLabel: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const w = 100 / Math.max(1, data.length);
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <figure className={cn("w-full", className)}>
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label={`${ariaLabel}. Total ${format(total)}.`}>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2="100" y1={height * f} y2={height * f} stroke="#e4e4e7" strokeWidth="0.3" vectorEffect="non-scaling-stroke" />
        ))}
        {data.map((d, i) => {
          const h = (d.value / max) * (height - 6);
          return (
            <rect key={i} x={i * w + w * 0.15} y={height - h} width={w * 0.7} height={Math.max(h, d.value > 0 ? 1 : 0)} rx="0.6" fill={color} opacity={0.9}>
              <title>{`${d.label}: ${format(d.value)}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
        <span>{data[0]?.label}</span>
        <span>{data[Math.floor(data.length / 2)]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </figure>
  );
}

export function LineChart({ series, height = 180, format = (v: number) => String(v), ariaLabel }: { series: { name: string; color: string; points: Point[] }[]; height?: number; format?: (v: number) => string; ariaLabel: string }) {
  const all = series.flatMap((s) => s.points.map((p) => p.value));
  if (!all.length) return <p className="text-sm text-muted-foreground">No data yet.</p>;
  const min = Math.min(...all), max = Math.max(...all);
  const pad = (max - min) * 0.15 || 1;
  const lo = min - pad, hi = max + pad;
  const n = Math.max(...series.map((s) => s.points.length));
  const x = (i: number) => (n <= 1 ? 50 : (i / (n - 1)) * 100);
  const y = (v: number) => height - ((v - lo) / (hi - lo)) * height;
  return (
    <figure>
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label={ariaLabel}>
        {series.map((s) => (
          <g key={s.name}>
            <polyline fill="none" stroke={s.color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" points={s.points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} />
            {s.points.map((p, i) => (
              <circle key={i} cx={x(i)} cy={y(p.value)} r="1.2" fill={s.color} vectorEffect="non-scaling-stroke">
                <title>{`${p.label}: ${format(p.value)}`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
        <span>{series[0]?.points[0]?.label}</span>
        <span>{series[0]?.points[series[0].points.length - 1]?.label}</span>
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: s.color }} />
            {s.name}: <b className="font-semibold text-zinc-800">{format(s.points[s.points.length - 1]?.value ?? 0)}</b>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Weekday × hour heatmap of averages (hours in IST). */
export function Heatmap({ grid, fromHour = 11, toHour = 23, unit = "orders" }: { grid: number[][]; fromHour?: number; toHour?: number; unit?: string }) {
  const max = Math.max(0.01, ...grid.flat());
  const hours = Array.from({ length: toHour - fromHour + 1 }, (_, i) => fromHour + i);
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <div className="overflow-x-auto" tabIndex={0}>
      <table className="w-full border-separate border-spacing-0.5 text-[10px]" aria-label={`Average ${unit} by weekday and hour`}>
        <thead>
          <tr>
            <th className="w-10" />
            {hours.map((h) => (
              <th key={h} scope="col" className="font-normal text-muted-foreground">
                {h % 3 === 0 ? `${h}` : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {order.map((d) => (
            <tr key={d}>
              <th scope="row" className="pr-1 text-left font-medium text-muted-foreground">
                {DAYS[d]}
              </th>
              {hours.map((h) => {
                const v = grid[d]?.[h] ?? 0;
                const a = v / max;
                return (
                  <td key={h} title={`${DAYS[d]} ${h}:00: avg ${v.toFixed(1)} ${unit}`} className="h-5 min-w-4 rounded-sm" style={{ background: v === 0 ? "#f4f4f5" : `color-mix(in oklch, var(--brand) ${Math.round(15 + a * 85)}%, white)` }}>
                    <span className="sr-only">{v.toFixed(1)}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted-foreground">Darker = busier. Hours in IST.</p>
    </div>
  );
}

export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const tone = pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span className="tabular">
          {value} / {max}
        </span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-zinc-100" role="meter" aria-valuenow={value} aria-valuemax={max} aria-label={label}>
        <div className={cn("h-2 rounded-full", tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
