/**
 * Deterministic / statistical "AI" engines. No network, no paid model: every feature works
 * offline. Pure functions so they are unit-tested directly.
 */
import { addDays, weekday } from "@/lib/time";

// ---------------- Demand forecast ----------------

export type DailyQty = { date: string; itemId: string; qty: number };
export type Forecast = { itemId: string; forecast: number; prep: number; low: number; high: number; confidence: "high" | "medium" | "low"; basis: string; trend: number };

const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Same-weekday weighted average of up to 8 previous weeks (recent weeks weigh more), times a
 * capped trend factor (last 14 days vs the 14 before), with an uncertainty band from the spread.
 * `prep` adds the buffer and rounds up: that is what the kitchen should prepare.
 */
export function forecastItems(history: DailyQty[], targetDate: string, opts: { bufferPct?: number; weeks?: number } = {}): Forecast[] {
  const weeks = opts.weeks ?? 8;
  const buffer = 1 + (opts.bufferPct ?? 10) / 100;
  const byItem = new Map<string, Map<string, number>>();
  for (const h of history) {
    const m = byItem.get(h.itemId) ?? byItem.set(h.itemId, new Map()).get(h.itemId)!;
    m.set(h.date, (m.get(h.date) ?? 0) + h.qty);
  }
  const out: Forecast[] = [];
  for (const [itemId, days] of byItem) {
    const samples: number[] = [];
    const weights: number[] = [];
    for (let w = 1; w <= weeks; w++) {
      const d = addDays(targetDate, -7 * w);
      samples.push(days.get(d) ?? 0);
      weights.push(weeks + 1 - w);
    }
    const wsum = weights.reduce((a, b) => a + b, 0);
    const base = samples.reduce((s, v, i) => s + v * weights[i], 0) / wsum;
    let recent = 0;
    let before = 0;
    for (let k = 1; k <= 14; k++) recent += days.get(addDays(targetDate, -k)) ?? 0;
    for (let k = 15; k <= 28; k++) before += days.get(addDays(targetDate, -k)) ?? 0;
    const trend = before > 0 ? Math.min(1.25, Math.max(0.8, recent / before)) : 1;
    const f = base * trend;
    const mad = median(samples.map((v) => Math.abs(v - median(samples))));
    const spread = mad * 1.4826;
    const cv = f > 0 ? spread / f : 1;
    if (f < 0.05 && !samples.some((x) => x > 0)) continue;
    out.push({
      itemId,
      forecast: Math.round(f * 10) / 10,
      prep: Math.ceil(f * buffer),
      low: Math.max(0, Math.floor(f - spread)),
      high: Math.ceil(f + spread),
      confidence: cv < 0.25 ? "high" : cv < 0.5 ? "medium" : "low",
      basis: `${samples.filter((x) => x > 0).length}/${weeks} same-weekday samples (${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][weekday(targetDate)]}), trend ×${trend.toFixed(2)}`,
      trend,
    });
  }
  return out.sort((a, b) => b.forecast - a.forecast);
}

// ---------------- Menu engineering (Kasavana & Smith) ----------------

export type MeInput = { itemId: string; name: string; category: string; qty: number; revenue: number; cost: number };
export type MeClass = "star" | "plowhorse" | "puzzle" | "dog";
export type MeRow = MeInput & { mix: number; cm: number; cmTotal: number; popular: boolean; profitable: boolean; cls: MeClass; action: string; foodCostPct: number };

const ACTIONS: Record<MeClass, (r: MeRow) => string> = {
  star: () => "Keep quality and portion exact; feature it at the top of the menu and in combos.",
  plowhorse: (r) => `Popular but thin margin (food cost ${r.foodCostPct.toFixed(0)}%). Re-cost the recipe, trim garnish/portion slightly, or raise the price by ₹10-20.`,
  puzzle: () => "Profitable but slow. Rename/describe better, have captains recommend it, add a photo, or place it beside a star.",
  dog: () => "Low sales and low margin. Replace it, rework the recipe, or keep only if it serves a must-have guest need.",
};

/**
 * Per category: popular if menu mix ≥ 70% of a fair share (0.7 / items in category);
 * profitable if unit contribution margin ≥ the category's weighted average CM.
 */
export function menuEngineering(items: MeInput[]): MeRow[] {
  const out: MeRow[] = [];
  const cats = new Map<string, MeInput[]>();
  for (const i of items) (cats.get(i.category) ?? cats.set(i.category, []).get(i.category)!).push(i);
  for (const list of cats.values()) {
    const totalQty = list.reduce((s, i) => s + i.qty, 0);
    if (!totalQty) continue;
    const cmTotalAll = list.reduce((s, i) => s + (i.revenue - i.cost), 0);
    const avgCm = cmTotalAll / totalQty;
    const threshold = 0.7 / list.length;
    for (const i of list) {
      const mix = i.qty / totalQty;
      const cm = i.qty ? (i.revenue - i.cost) / i.qty : 0;
      const popular = mix >= threshold;
      const profitable = cm >= avgCm;
      const cls: MeClass = popular && profitable ? "star" : popular ? "plowhorse" : profitable ? "puzzle" : "dog";
      const row: MeRow = { ...i, mix, cm: Math.round(cm), cmTotal: i.revenue - i.cost, popular, profitable, cls, action: "", foodCostPct: i.revenue ? (i.cost * 100) / i.revenue : 0 };
      row.action = ACTIONS[cls](row);
      out.push(row);
    }
  }
  return out.sort((a, b) => b.cmTotal - a.cmTotal);
}

// ---------------- Anomaly alerts (void / discount abuse) ----------------

export type StaffSignal = { id: string; name: string; role: string; orders: number; punched: number; cancels: number; cancelValue: number; ncValue: number; discBills: number; discValue: number; bills: number; billedValue: number; reopens: number; reprints: number; voids: number };
export type Anomaly = { staffId: string; name: string; role: string; metric: string; value: number; peerMedian: number; severity: "high" | "medium"; detail: string };

/**
 * Robust outliers among peers: a rate is flagged when it is above median + 3 × MAD (scaled) and at
 * least 2× the median, and clears an absolute floor (so tiny samples are not flagged).
 */
export function detectAnomalies(signals: StaffSignal[]): Anomaly[] {
  const metrics: { key: string; label: string; rate: (s: StaffSignal) => number | null; floor: number; fmt: (v: number) => string }[] = [
    { key: "cancel_after_kot", label: "Cancellations after KOT (% of value punched)", rate: (s) => (s.punched > 50_000 ? (s.cancelValue * 100) / s.punched : null), floor: 3, fmt: (v) => `${v.toFixed(1)}%` },
    { key: "discount", label: "Discount given (% of value billed)", rate: (s) => (s.billedValue > 100_000 ? (s.discValue * 100) / s.billedValue : null), floor: 2, fmt: (v) => `${v.toFixed(1)}%` },
    { key: "reopen", label: "Bills reopened after printing (per 100 bills)", rate: (s) => (s.bills >= 20 ? (s.reopens * 100) / s.bills : null), floor: 3, fmt: (v) => v.toFixed(1) },
    { key: "reprint", label: "Duplicate bill prints (per 100 bills)", rate: (s) => (s.bills >= 20 ? (s.reprints * 100) / s.bills : null), floor: 6, fmt: (v) => v.toFixed(1) },
    { key: "complimentary", label: "Complimentary items (% of value punched)", rate: (s) => (s.punched > 50_000 ? (s.ncValue * 100) / s.punched : null), floor: 2, fmt: (v) => `${v.toFixed(1)}%` },
  ];
  const out: Anomaly[] = [];
  for (const m of metrics) {
    const vals = signals.map((s) => ({ s, v: m.rate(s) })).filter((x): x is { s: StaffSignal; v: number } => x.v != null);
    if (vals.length < 2) continue;
    const med = median(vals.map((x) => x.v));
    const mad = median(vals.map((x) => Math.abs(x.v - med))) * 1.4826;
    for (const { s, v } of vals) {
      const limit = med + 3 * Math.max(mad, 0.25);
      if (v >= m.floor && v > limit && v >= med * 2) {
        out.push({ staffId: s.id, name: s.name, role: s.role, metric: m.label, value: Math.round(v * 10) / 10, peerMedian: Math.round(med * 10) / 10, severity: v > limit * 1.5 ? "high" : "medium", detail: `${m.fmt(v)} vs peer median ${m.fmt(med)}` });
      }
    }
  }
  return out.sort((a, b) => (a.severity === b.severity ? b.value / Math.max(0.1, b.peerMedian) - a.value / Math.max(0.1, a.peerMedian) : a.severity === "high" ? -1 : 1));
}

// ---------------- Reorder suggestions ----------------

export type ReorderIn = { id: string; name: string; unit: string; qty: number; packSize: number; leadDays: number; parLevel: number; reorderLevel: number; costPerUnit: number; supplier: string | null; dailyUse: number };
export type ReorderOut = ReorderIn & { daysLeft: number | null; suggest: number; value: number; reason: string };

/** need = daily use × (lead days + cover days) × safety − stock, rounded up to the pack size. */
export function reorderSuggestions(list: ReorderIn[], opts: { coverDays?: number; safety?: number } = {}): ReorderOut[] {
  const cover = opts.coverDays ?? 2;
  const safety = 1 + (opts.safety ?? 0.2);
  const out: ReorderOut[] = [];
  for (const i of list) {
    const target = Math.max(i.dailyUse * (i.leadDays + cover) * safety, i.qty <= i.reorderLevel ? i.parLevel : 0);
    const need = target - Math.max(0, i.qty);
    const daysLeft = i.dailyUse > 0 ? Math.max(0, i.qty) / i.dailyUse : null;
    if (need <= 0 && !(i.qty <= i.reorderLevel)) continue;
    const pack = i.packSize > 0 ? i.packSize : 1;
    const suggest = Math.max(pack, Math.ceil(Math.max(0, need) / pack) * pack);
    out.push({ ...i, daysLeft: daysLeft == null ? null : Math.round(daysLeft * 10) / 10, suggest: Math.round(suggest * 1000) / 1000, value: Math.round(suggest * i.costPerUnit), reason: i.qty <= i.reorderLevel ? "Below reorder level" : `Runs out in ~${daysLeft?.toFixed(1)} days; supplier lead time ${i.leadDays} d` });
  }
  return out.sort((a, b) => (a.daysLeft ?? 99) - (b.daysLeft ?? 99));
}

// ---------------- Review reply drafts ----------------

const POS = ["amazing", "awesome", "great", "good", "tasty", "delicious", "excellent", "best", "love", "loved", "lovely", "fresh", "polite", "quick", "clean", "mast", "zabardast", "badhiya", "swad", "spot on", "value", "nice", "superb", "perfect", "thank"];
const NEG = ["cold", "late", "slow", "rude", "dirty", "bad", "worst", "stale", "oily", "chewy", "disappointed", "never", "noisy", "average", "kam", "bekar", "bakwas", "overpriced", "expensive", "waited", "wrong", "not clean", "unprofessional", "lukewarm", "problem"];
const ASPECTS: [string, string[]][] = [
  ["taste", ["taste", "tasty", "delicious", "swad", "flavour", "flavor", "bland", "spicy"]],
  ["service", ["service", "waiter", "staff", "rude", "polite", "manager"]],
  ["delivery time", ["late", "delivery", "waited", "minutes", "slow", "took"]],
  ["temperature", ["cold", "lukewarm", "hot"]],
  ["quantity", ["quantity", "portion", "kam"]],
  ["price", ["price", "expensive", "overpriced", "value"]],
  ["hygiene", ["clean", "dirty", "hygiene", "hair"]],
  ["packaging", ["packaging", "packed", "spill"]],
  ["billing", ["bill", "charged", "overcharged"]],
  ["ambience", ["ambience", "noisy", "music", "seating"]],
];

export function analyseReview(text: string, rating: number) {
  const t = ` ${text.toLowerCase()} `;
  const pos = POS.filter((w) => t.includes(w)).length;
  const neg = NEG.filter((w) => t.includes(w)).length;
  const score = (rating - 3) * 1.5 + pos - neg * 1.2;
  const sentiment: "positive" | "mixed" | "negative" = score >= 1.5 ? "positive" : score <= -1.5 ? "negative" : "mixed";
  const aspects = ASPECTS.filter(([, words]) => words.some((w) => t.includes(w))).map(([a]) => a);
  return { sentiment, aspects, score: Math.round(score * 10) / 10 };
}

const FIX: Record<string, string> = {
  "delivery time": "we are reviewing our kitchen-to-rider handover times",
  temperature: "we have asked the kitchen to seal and dispatch orders straight off the stove",
  service: "we have spoken to the team on duty",
  quantity: "we are re-checking our portion sizes",
  taste: "our head chef is reviewing the recipe",
  hygiene: "we have done a full cleaning check of the area",
  billing: "the manager has re-checked the billing process",
  packaging: "we are improving our packaging",
  price: "we will share this with our menu team",
  ambience: "we are working on the seating area",
};

/** Reply draft that thanks, acknowledges the specific points and offers a next step; never invents facts. */
export function draftReviewReply(r: { text: string; rating: number; author: string }, restaurant: string): { reply: string; sentiment: string; aspects: string[] } {
  const a = analyseReview(r.text, r.rating);
  const name = r.author.split(/\s+/)[0] || "there";
  let reply: string;
  if (a.sentiment === "positive") {
    reply = `Thank you so much, ${name}! We're delighted you enjoyed ${a.aspects.includes("taste") ? "the food" : "your visit"} at ${restaurant}${a.aspects.includes("service") ? " and that our team took good care of you" : ""}. We'll share your kind words with the kitchen. See you again soon!`;
  } else {
    const issues = a.aspects.filter((x) => FIX[x]);
    const fixes = issues.slice(0, 2).map((x) => FIX[x]);
    reply = `Dear ${name}, thank you for telling us about your experience${issues.length ? ` with the ${issues.slice(0, 2).join(" and ")}` : ""}, and we're sorry it fell short of what you expect from ${restaurant}. ${fixes.length ? `${fixes.join(", and ")[0].toUpperCase()}${fixes.join(", and ").slice(1)}. ` : ""}We'd like to make it right: please share your order details at our outlet or reply here so our manager can contact you.`;
    if (a.sentiment === "mixed" && r.rating >= 3) reply = `Thanks for the feedback, ${name}! Glad parts of your visit worked for you. ${reply.split(". ").slice(1).join(". ")}`;
  }
  return { reply, sentiment: a.sentiment, aspects: a.aspects };
}

// ---------------- "Ask your restaurant data": intent parser ----------------

export type Intent = "sales" | "top_items" | "worst_items" | "peak_hours" | "food_cost" | "covers" | "avg_bill" | "voids" | "discounts" | "low_stock" | "best_staff" | "channels" | "wastage" | "payment_modes" | "unknown";
export type Period = { label: string; from: string; to: string };

export function parsePeriod(q: string, today: string): Period {
  const s = q.toLowerCase();
  if (/yesterday|kal\b/.test(s)) return { label: "yesterday", from: addDays(today, -1), to: addDays(today, -1) };
  if (/last week|pichle hafte/.test(s)) {
    const dow = weekday(today) || 7;
    const end = addDays(today, -dow);
    return { label: "last week", from: addDays(end, -6), to: end };
  }
  if (/this week|is hafte/.test(s)) {
    const dow = weekday(today) || 7;
    return { label: "this week", from: addDays(today, -(dow - 1)), to: today };
  }
  if (/last month|pichle mahine/.test(s)) {
    const first = `${today.slice(0, 8)}01`;
    const end = addDays(first, -1);
    return { label: "last month", from: `${end.slice(0, 8)}01`, to: end };
  }
  if (/this month|is mahine|month/.test(s)) return { label: "this month", from: `${today.slice(0, 8)}01`, to: today };
  const m = /last (\d{1,3}) days/.exec(s);
  if (m) return { label: `last ${m[1]} days`, from: addDays(today, -Number(m[1]) + 1), to: today };
  if (/today|aaj/.test(s)) return { label: "today", from: today, to: today };
  return { label: "last 30 days", from: addDays(today, -29), to: today };
}

export function parseIntent(q: string): Intent {
  const s = q.toLowerCase();
  const has = (...w: string[]) => w.some((x) => s.includes(x));
  if (has("food cost", "cost %", "margin")) return "food_cost";
  if (has("worst", "least", "slow mov", "not selling", "dog")) return "worst_items";
  if (has("top", "best sell", "best-sell", "popular", "most sold", "bestseller")) return "top_items";
  if (has("peak", "busiest", "rush", "busy")) return "peak_hours";
  if (has("cover", "guests", "footfall")) return "covers";
  if (has("average bill", "avg bill", "ticket size", "per bill", "apc")) return "avg_bill";
  if (has("void", "cancel")) return "voids";
  if (has("discount")) return "discounts";
  if (has("low stock", "stock", "reorder", "inventory")) return "low_stock";
  if (has("captain", "staff", "waiter", "employee")) return "best_staff";
  if (has("swiggy", "zomato", "online", "channel", "takeaway", "delivery", "dine")) return "channels";
  if (has("wastage", "waste")) return "wastage";
  if (has("upi", "cash", "card", "payment")) return "payment_modes";
  if (has("sales", "revenue", "sale", "earn", "kitna", "business", "turnover")) return "sales";
  return "unknown";
}
