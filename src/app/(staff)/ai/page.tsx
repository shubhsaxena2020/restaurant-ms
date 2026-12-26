import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ingredients, outlets, reviews } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opOutlet, scopeOutlet } from "@/lib/outlet";
import { getSetting } from "@/lib/settings";
import { addDays, businessDate, fmtDate } from "@/lib/time";
import { formatINR } from "@/lib/money";
import { fmtQty } from "@/lib/qty";
import { EngineNote, PageHeader, Section, StatusBadge } from "@/components/kit";
import { AskData, ReviewReplies } from "@/components/ai-widgets";
import { anomaliesView, forecastView, llmConfig, menuEngineeringView, reorderView } from "@/server/ai";

export const metadata: Metadata = { title: "AI insights" };

const CLS_LABEL = { star: "Star", plowhorse: "Plowhorse", puzzle: "Puzzle", dog: "Dog" } as const;

export default async function AiPage() {
  const user = await requirePage("ai.view");
  const db = await getDb();
  const [ai, ops, scoped, op] = await Promise.all([getSetting(db, "ai"), getSetting(db, "ops"), scopeOutlet(user), opOutlet(db, user)]);
  const today = businessDate(new Date(), ops.dayCutoffHour);
  const tomorrow = addDays(today, 1);
  const scope30 = { from: addDays(today, -30), to: addDays(today, -1), outletId: scoped };
  const [fc, me, an, ro, rv, ings, [outlet]] = await Promise.all([
    forecastView(db, op, tomorrow, ai.forecastBufferPct),
    menuEngineeringView(db, scope30),
    anomaliesView(db, { from: addDays(today, -ai.anomalyLookbackDays), to: today, outletId: scoped }),
    reorderView(db, op, today, ai.forecastBufferPct),
    db.select().from(reviews).orderBy(desc(reviews.at)).limit(12),
    db.select({ id: ingredients.id, name: ingredients.name, unit: ingredients.unit }).from(ingredients),
    db.select({ name: outlets.name }).from(outlets).where(eq(outlets.id, op)).limit(1),
  ]);
  const llm = Boolean(llmConfig());
  const ingMap = new Map(ings.map((i) => [i.id, i]));
  const stations = [...new Set(fc.rows.map((r) => r.station))];
  const meCounts = { star: 0, plowhorse: 0, puzzle: 0, dog: 0 };
  for (const r of me) meCounts[r.cls]++;
  return (
    <div className="grid gap-5">
      <PageHeader title="AI insights" description="Forecasts, menu engineering, leakage alerts, reorder lists, review replies and questions about your data. Every result says which engine produced it." />
      <EngineNote engine={llm ? "llm" : "rules"} />
      <Section id="forecast" title={`Prep list for tomorrow (${fc.weekday}, ${fmtDate(tomorrow)}) · ${outlet?.name}`} description={`Weighted same-weekday average of the last 8 weeks × recent trend, plus a ${ai.forecastBufferPct}% buffer. Built-in statistical engine.`}>
        <div className="grid gap-4 lg:grid-cols-3">
          {stations.map((s) => (
            <div key={s}>
              <p className="mb-1 text-xs font-semibold text-stone-500 uppercase">{s}</p>
              <ul className="space-y-0.5 text-sm">
                {fc.rows
                  .filter((r) => r.station === s)
                  .slice(0, 12)
                  .map((r) => (
                    <li key={r.itemId} className="flex justify-between gap-2" title={r.basis}>
                      <span className="truncate">{r.name}</span>
                      <span className="tabular shrink-0">
                        <b>{r.prep}</b> <span className="text-xs text-muted-foreground">({r.low}-{r.high}, {r.confidence})</span>
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-medium">Raw ingredients needed for tomorrow&apos;s prep</summary>
          <ul className="mt-2 grid gap-x-6 text-sm sm:grid-cols-3">
            {[...fc.needs]
              .sort((a, b) => b[1] - a[1])
              .map(([id, q]) => (
                <li key={id} className="flex justify-between">
                  <span>{ingMap.get(id)?.name}</span>
                  <span className="tabular">{fmtQty(Math.round(q * 1000) / 1000, ingMap.get(id)?.unit ?? "")}</span>
                </li>
              ))}
          </ul>
        </details>
      </Section>
      <Section id="menu-engineering" title="Menu engineering (last 30 days)" description={`Kasavana-Smith per category: popular = menu mix ≥ 70% of a fair share; profitable = contribution margin ≥ category average. ${meCounts.star} stars · ${meCounts.plowhorse} plowhorses · ${meCounts.puzzle} puzzles · ${meCounts.dog} dogs.`} bodyClassName="p-0">
        <div className="max-h-[520px] overflow-auto" tabIndex={0} role="region" aria-label="Menu engineering table">
          <table className="w-full text-sm" data-testid="menu-engineering">
            <thead className="sticky top-0 bg-stone-50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2">Class</th>
                <th className="px-3 py-2 text-right">Sold</th>
                <th className="px-3 py-2 text-right">Mix</th>
                <th className="px-3 py-2 text-right">CM / unit</th>
                <th className="px-3 py-2 text-right">Food cost</th>
                <th className="px-3 py-2">What to do</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {me.map((r) => (
                <tr key={r.itemId}>
                  <td className="px-3 py-1.5">
                    {r.name} <span className="text-xs text-muted-foreground">· {r.category}</span>
                  </td>
                  <td className="px-3 py-1.5">
                    <StatusBadge status={r.cls} label={CLS_LABEL[r.cls]} />
                  </td>
                  <td className="px-3 py-1.5 text-right tabular">{r.qty}</td>
                  <td className="px-3 py-1.5 text-right tabular">{(r.mix * 100).toFixed(1)}%</td>
                  <td className="px-3 py-1.5 text-right tabular">{formatINR(r.cm)}</td>
                  <td className="px-3 py-1.5 text-right tabular">{r.foodCostPct.toFixed(0)}%</td>
                  <td className="px-3 py-1.5 text-xs text-stone-600">{r.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section id="anomalies" title={`Leakage & anomaly alerts (last ${ai.anomalyLookbackDays} days)`} description="Robust outliers vs peers (median + 3 × MAD, at least 2× the median, minimum sample sizes). An alert is a reason to look, not proof of wrongdoing.">
        {an.staff.length ? (
          <ul className="grid gap-2" data-testid="anomalies">
            {an.staff.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
                <StatusBadge status={a.severity === "high" ? "high" : "medium"} label={a.severity} />
                <b>{a.name}</b> <span className="text-muted-foreground">({a.role})</span>
                <span>{a.metric}:</span>
                <b>{a.detail}</b>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No unusual patterns found.</p>
        )}
        {an.cash.length > 0 && (
          <div className="mt-3 text-sm">
            <p className="text-xs font-semibold text-stone-500 uppercase">Cash short/over by ₹200 or more at day close</p>
            {an.cash.slice(0, 8).map((c, i) => (
              <p key={i}>
                {fmtDate(c.date)}: {formatINR(c.variance)} {c.note && `· ${c.note}`}
              </p>
            ))}
          </div>
        )}
      </Section>
      <Section id="reorder" title={`Reorder suggestions · ${outlet?.name}`} description="Daily use from tomorrow's forecast × recipes (or last 14 days' actual use, whichever is higher) × (supplier lead time + 2 days cover) + 20% safety − stock, rounded to the pack size.">
        <div className="overflow-x-auto" tabIndex={0}>
          <table className="w-full text-sm" data-testid="reorder">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1 pr-3">Ingredient</th>
                <th className="py-1 pr-3">Supplier</th>
                <th className="py-1 pr-3 text-right">In stock</th>
                <th className="py-1 pr-3 text-right">Days left</th>
                <th className="py-1 pr-3 text-right">Order</th>
                <th className="py-1 pr-3 text-right">Approx. value</th>
                <th className="py-1">Why</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {ro.map((r) => (
                <tr key={r.id}>
                  <td className="py-1 pr-3">{r.name}</td>
                  <td className="py-1 pr-3 text-xs">{r.supplier ?? "—"}</td>
                  <td className="py-1 pr-3 text-right tabular">{fmtQty(r.qty, r.unit)}</td>
                  <td className="py-1 pr-3 text-right tabular">{r.daysLeft ?? "—"}</td>
                  <td className="py-1 pr-3 text-right font-semibold tabular">{fmtQty(r.suggest, r.unit)}</td>
                  <td className="py-1 pr-3 text-right tabular">{formatINR(r.value)}</td>
                  <td className="py-1 text-xs text-muted-foreground">{r.reason}</td>
                </tr>
              ))}
              {!ro.length && (
                <tr>
                  <td colSpan={7} className="py-3 text-muted-foreground">
                    Nothing to order right now.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section id="ask" title="Ask your restaurant data">
          <AskData llm={llm} />
        </Section>
        <Section id="reviews" title="Review reply drafts" description="Sentiment and topics detected from the text; the draft acknowledges the specific issue and never invents offers.">
          <ReviewReplies reviews={rv.map((r) => ({ id: r.id, platform: r.platform, rating: r.rating, author: r.author, text: r.text, reply: r.reply, at: r.at.toISOString() }))} />
        </Section>
      </div>
    </div>
  );
}
