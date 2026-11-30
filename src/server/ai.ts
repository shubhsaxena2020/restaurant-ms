import { and, eq, gte, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { aiInteractions, dayCloses, menuCategories, menuItems, recipeLines } from "@/db/schema";
import { detectAnomalies, forecastItems, menuEngineering, parseIntent, parsePeriod, reorderSuggestions, type Intent } from "@/lib/ai/engines";
import { formatINR } from "@/lib/money";
import { addDays, WEEKDAYS } from "@/lib/time";
import { stockList } from "./inventory";
import * as st from "./stats";

// ---------------- Optional LLM (OpenAI-compatible), only when configured ----------------

export function llmConfig() {
  const base = process.env.AI_BASE_URL;
  const key = process.env.AI_API_KEY;
  const model = process.env.AI_MODEL;
  return base && key && model ? { base: base.replace(/\/$/, ""), key, model } : null;
}

/** Calls the configured model with aggregated, non-identifying data only. Returns null on any failure. */
export async function callLlm(db: DB, feature: string, system: string, user: string, userId: string | null): Promise<string | null> {
  const cfg = llmConfig();
  if (!cfg) return null;
  const t = Date.now();
  try {
    const r = await fetch(`${cfg.base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify({ model: cfg.model, temperature: 0.3, max_tokens: 400, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    const out = j.choices?.[0]?.message?.content?.trim() ?? null;
    await db.insert(aiInteractions).values({ feature, engine: "llm", output: (out ?? "").slice(0, 2000), latencyMs: Date.now() - t, userId });
    return out;
  } catch (e) {
    console.error("llm failed", feature, (e as Error).name);
    return null;
  }
}

async function logRules(db: DB, feature: string, output: string, userId: string | null) {
  await db.insert(aiInteractions).values({ feature, engine: "rules", output: output.slice(0, 2000), userId }).catch(() => {});
}

// ---------------- Forecast & prep list ----------------

export async function forecastView(db: DB, outletId: string, targetDate: string, bufferPct: number) {
  const [history, items, cats, recipes] = await Promise.all([
    st.dailyItemQty(db, outletId, addDays(targetDate, -63), addDays(targetDate, -1)),
    db.select({ id: menuItems.id, name: menuItems.name, categoryId: menuItems.categoryId, station: menuItems.stationCode }).from(menuItems),
    db.select({ id: menuCategories.id, name: menuCategories.name, station: menuCategories.stationCode }).from(menuCategories),
    db.select().from(recipeLines),
  ]);
  const fc = forecastItems(history, targetDate, { bufferPct });
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const catMap = new Map(cats.map((c) => [c.id, c]));
  const rows = fc.map((f) => {
    const it = itemMap.get(f.itemId);
    const c = it ? catMap.get(it.categoryId) : undefined;
    return { ...f, name: it?.name ?? "?", category: c?.name ?? "", station: it?.station ?? c?.station ?? "KITCHEN" };
  });
  // Ingredient needs for tomorrow from the forecast (prep quantities) × recipes.
  const needs = new Map<string, number>();
  for (const f of fc) for (const r of recipes.filter((x) => x.itemId === f.itemId)) needs.set(r.ingredientId, (needs.get(r.ingredientId) ?? 0) + r.qty * f.prep);
  return { rows, needs, weekday: WEEKDAYS[new Date(targetDate + "T00:00:00Z").getUTCDay()] };
}

// ---------------- Menu engineering ----------------

export async function menuEngineeringView(db: DB, scope: st.Scope) {
  const items = await st.itemSales(db, scope);
  return menuEngineering(items.map((i) => ({ itemId: i.itemId, name: i.name, category: i.category, qty: i.qty, revenue: i.revenue, cost: i.cost })));
}

// ---------------- Anomalies ----------------

export async function anomaliesView(db: DB, scope: st.Scope) {
  const [signals, cash] = await Promise.all([
    st.staffSignals(db, scope),
    db
      .select()
      .from(dayCloses)
      .where(and(gte(dayCloses.businessDate, scope.from), scope.outletId ? eq(dayCloses.outletId, scope.outletId) : undefined, sql`abs(${dayCloses.variance}) >= 20000`)),
  ]);
  return { staff: detectAnomalies(signals), signals, cash: cash.map((c) => ({ date: c.businessDate, outletId: c.outletId, variance: c.variance, note: c.note })) };
}

// ---------------- Reorder ----------------

export async function reorderView(db: DB, outletId: string, today: string, bufferPct: number) {
  const [stockRows, fc, actual] = await Promise.all([
    stockList(db, outletId),
    forecastView(db, outletId, addDays(today, 1), bufferPct),
    db.execute(sql`select ingredient_id, -sum(qty) / 14.0 as daily from stock_moves where outlet_id = ${outletId} and kind in ('sale','reversal') and business_date between ${addDays(today, -14)} and ${addDays(today, -1)} group by 1`),
  ]);
  const actualMap = new Map((Array.isArray(actual) ? actual : (actual as { rows: unknown[] }).rows).map((r) => [(r as { ingredient_id: string }).ingredient_id, Number((r as { daily: string }).daily)]));
  const list = reorderSuggestions(
    stockRows.map((s) => ({ id: s.id, name: s.name, unit: s.unit, qty: s.qty, packSize: s.packSize, leadDays: s.leadDays, parLevel: s.parLevel, reorderLevel: s.reorderLevel, costPerUnit: s.costPerUnit, supplier: s.supplier, dailyUse: Math.max(fc.needs.get(s.id) ?? 0, actualMap.get(s.id) ?? 0) })),
  );
  return list;
}

// ---------------- Ask your restaurant data ----------------

export type Answer = { intent: Intent; period: string; text: string; table?: { head: string[]; rows: (string | number)[][] }; engine: "rules" | "llm"; llmNote?: string };

export async function askData(db: DB, a: { question: string; outletId: string | null; today: string; userId: string | null }): Promise<Answer> {
  const intent = parseIntent(a.question);
  const p = parsePeriod(a.question, a.today);
  const scope: st.Scope = { from: p.from, to: p.to, outletId: a.outletId };
  let text = "";
  let table: Answer["table"];
  switch (intent) {
    case "sales":
    case "avg_bill":
    case "covers": {
      const s = await st.salesSummary(db, scope);
      text = `Net sales ${p.label}: ${formatINR(s.net)} from ${s.bills} bills (average bill ${formatINR(s.avgBill)}). Dine-in covers: ${s.covers}, spend per cover ${formatINR(s.perCover)} before tax. Discounts given: ${formatINR(s.discounts)}.`;
      break;
    }
    case "top_items":
    case "worst_items": {
      const items = await st.itemSales(db, scope);
      const list = intent === "top_items" ? items.slice(0, 8) : [...items].sort((x, y) => x.qty - y.qty).slice(0, 8);
      text = intent === "top_items" ? `Best sellers ${p.label} by revenue: ${list.slice(0, 3).map((i) => i.name).join(", ")}.` : `Slowest movers ${p.label}: ${list.slice(0, 3).map((i) => i.name).join(", ")}. See Menu engineering for what to do with them.`;
      table = { head: ["Item", "Qty", "Revenue"], rows: list.map((i) => [i.name, i.qty, formatINR(i.revenue)]) };
      break;
    }
    case "peak_hours": {
      const h = await st.salesByHour(db, scope);
      const top = [...h].sort((x, y) => y.orders - x.orders).slice(0, 3);
      text = `Busiest hours ${p.label}: ${top.map((t) => `${t.hour}:00-${t.hour + 1}:00 (${t.orders} bills)`).join(", ")}. Staff the floor and tandoor accordingly.`;
      table = { head: ["Hour", "Bills", "Sales"], rows: h.map((x) => [`${x.hour}:00`, x.orders, formatINR(x.net)]) };
      break;
    }
    case "food_cost": {
      const items = await st.itemSales(db, scope);
      const rev = items.reduce((s, i) => s + i.revenue, 0);
      const cost = items.reduce((s, i) => s + i.cost, 0);
      const worst = items.filter((i) => i.revenue > 0 && i.qty >= 5).sort((x, y) => y.cost / y.revenue - x.cost / x.revenue).slice(0, 5);
      text = `Theoretical food cost ${p.label}: ${rev ? ((cost * 100) / rev).toFixed(1) : "0"}% (recipe cost ${formatINR(cost)} on food sales ${formatINR(rev)}). Typical Indian casual dining runs 28-32%.`;
      table = { head: ["Highest food-cost items", "Food cost %"], rows: worst.map((i) => [i.name, `${((i.cost * 100) / i.revenue).toFixed(1)}%`]) };
      break;
    }
    case "voids":
    case "discounts": {
      const l = await st.leakage(db, scope);
      const v = l.voids.reduce((s, r) => s + Number(r.total ?? 0), 0);
      const d = l.discounts.reduce((s, r) => s + Number(r.discount ?? 0), 0);
      text = intent === "voids" ? `${l.voids.length} bills voided ${p.label} worth ${formatINR(v)}. Check AI insights → Anomalies for staff patterns.` : `${l.discounts.length} discounted bills ${p.label}, total discount ${formatINR(d)}.`;
      table = intent === "voids" ? { head: ["Bill", "Total", "Reason", "By"], rows: l.voids.slice(0, 10).map((r) => [String(r.number), formatINR(Number(r.total)), String(r.void_reason), String(r.by ?? "")]) } : { head: ["Bill", "Discount", "Reason", "By"], rows: l.discounts.slice(0, 10).map((r) => [String(r.number), formatINR(Number(r.discount)), String(r.discount_reason), String(r.by ?? "")]) };
      break;
    }
    case "low_stock": {
      if (!a.outletId) {
        text = "Pick one outlet (top bar) to see its stock.";
        break;
      }
      const rows = (await stockList(db, a.outletId)).filter((r) => r.low);
      text = rows.length ? `${rows.length} ingredients are at or below reorder level: ${rows.slice(0, 5).map((r) => r.name).join(", ")}.` : "No ingredient is below its reorder level.";
      table = { head: ["Ingredient", "In stock", "Reorder at"], rows: rows.map((r) => [r.name, `${r.qty} ${r.unit}`, `${r.reorderLevel} ${r.unit}`]) };
      break;
    }
    case "best_staff": {
      const rows = await st.staffPerformance(db, scope);
      text = rows.length ? `Top captain by sales ${p.label}: ${rows[0].name} (${formatINR(rows[0].sales)}, ${rows[0].covers} covers).` : "No captain-taken orders in this period.";
      table = { head: ["Captain", "Orders", "Sales", "Cancels after KOT"], rows: rows.map((r) => [r.name, r.orders, formatINR(r.sales), r.cancels]) };
      break;
    }
    case "channels": {
      const rows = await st.byChannel(db, scope);
      const total = rows.reduce((s, r) => s + r.net, 0);
      text = `Sales mix ${p.label}: ${rows.slice(0, 4).map((r) => `${r.source === "swiggy" || r.source === "zomato" ? r.source : r.type.replace("_", "-")} ${total ? Math.round((r.net * 100) / total) : 0}%`).join(", ")}.`;
      table = { head: ["Type", "Source", "Orders", "Sales"], rows: rows.map((r) => [r.type, r.source, r.orders, formatINR(r.net)]) };
      break;
    }
    case "wastage": {
      const rows = await st.wastage(db, scope);
      const total = rows.reduce((s, r) => s + r.value, 0);
      text = `Wastage ${p.label}: ${formatINR(total)}. Biggest: ${rows.slice(0, 3).map((r) => `${r.name} (${r.reason})`).join(", ") || "none"}.`;
      table = { head: ["Ingredient", "Reason", "Value"], rows: rows.slice(0, 10).map((r) => [r.name, r.reason, formatINR(r.value)]) };
      break;
    }
    case "payment_modes": {
      const m = await st.byMode(db, scope);
      const total = Object.values(m).reduce((s, v) => s + v, 0);
      text = `Payments ${p.label}: ${Object.entries(m).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${total ? Math.round((v * 100) / total) : 0}%`).join(", ")}.`;
      table = { head: ["Mode", "Amount"], rows: Object.entries(m).map(([k, v]) => [k, formatINR(v)]) };
      break;
    }
    default:
      text = "I can answer questions about sales, best/worst items, peak hours, food cost, covers, average bill, voids, discounts, low stock, captains, channel mix (Swiggy/Zomato/dine-in), wastage and payment modes, for periods like today, yesterday, this week, last month or last 7 days.";
  }
  const answer: Answer = { intent, period: p.label, text, table, engine: "rules" };
  if (llmConfig() && intent !== "unknown") {
    const llm = await callLlm(db, "ask_data", "You are an analyst for an Indian restaurant. Answer in 2-4 short sentences using ONLY the figures given. Use ₹ and Indian number style. If the data does not answer the question, say so.", JSON.stringify({ question: a.question.slice(0, 300), period: p.label, summary: text, table }), a.userId);
    if (llm) {
      answer.text = llm;
      answer.engine = "llm";
      answer.llmNote = text;
    }
  } else await logRules(db, "ask_data", text, a.userId);
  return answer;
}
