import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "@/db";
import { settings } from "@/db/schema";
import { isValidVpa } from "./upi";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #b45309");
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const reasonList = z.array(z.string().trim().min(2).max(60)).min(1).max(30);

/** Every brand-specific value lives here, so one build can be white-labelled for any restaurant. */
export const SETTINGS_SCHEMAS = {
  brand: z.object({
    name: z.string().trim().min(2).max(80),
    shortName: z.string().trim().min(1).max(24),
    tagline: z.string().max(120),
    legalName: z.string().max(120),
    primaryColor: hex,
    accentColor: hex,
    phone: z.string().max(20),
    email: z.string().max(120),
    website: z.string().max(200),
  }),
  billing: z.object({
    gstScheme: z.enum(["regular", "composition", "unregistered"]),
    pricesIncludeTax: z.boolean(),
    roundOff: z.boolean(),
    defaultTaxGroupId: z.string().min(1),
    cashierMaxDiscountPct: z.number().int().min(0).max(100),
    serviceChargeEnabled: z.boolean(),
    serviceChargeBp: z.number().int().min(0).max(2000),
    takeawayPacking: z.number().int().min(0).max(100000),
    deliveryCharge: z.number().int().min(0).max(100000),
    billFooter: z.string().max(400),
    upiPayeeName: z.string().max(50),
    upiId: z.string().trim().max(80).refine((v) => !v || isValidVpa(v), "Enter a UPI ID like name@okaxis"),
    cleaningAfterSettle: z.boolean(),
  }),
  taxGroups: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9_]{1,20}$/),
        name: z.string().min(1).max(40),
        components: z.array(z.object({ label: z.string().min(1).max(20), rateBp: z.number().int().min(0).max(5000) })).max(4),
      }),
    )
    .min(1)
    .max(12),
  ops: z.object({
    dayCutoffHour: z.number().int().min(0).max(8),
    kdsWarnMin: z.number().int().min(1).max(120),
    kdsLateMin: z.number().int().min(2).max(240),
    qrOrderingEnabled: z.boolean(),
    qrAutoAccept: z.boolean(),
    aggregatorAcceptSeconds: z.number().int().min(60).max(900),
    blockWhenNoStock: z.boolean(),
    defaultFloat: z.number().int().min(0).max(10_000_000),
    lateGraceMin: z.number().int().min(0).max(120),
  }),
  aggregators: z.object({
    swiggy: z.object({ enabled: z.boolean(), commissionPct: z.number().min(0).max(60) }),
    zomato: z.object({ enabled: z.boolean(), commissionPct: z.number().min(0).max(60) }),
  }),
  loyalty: z.object({
    enabled: z.boolean(),
    earnPer100: z.number().int().min(0).max(100),
    pointValuePaise: z.number().int().min(1).max(10000),
    minRedeemPoints: z.number().int().min(0).max(100000),
    maxRedeemPct: z.number().int().min(0).max(100),
  }),
  reasons: z.object({
    cancel: reasonList,
    discount: reasonList,
    wastage: reasonList,
    nc: reasonList,
    reject: reasonList,
    void: reasonList,
  }),
  shifts: z.array(z.object({ id: z.string().regex(/^[a-z0-9_]{1,20}$/), name: z.string().min(1).max(30), start: hhmm, end: hhmm })).min(1).max(8),
  ai: z.object({ enabled: z.boolean(), forecastBufferPct: z.number().int().min(0).max(100), anomalyLookbackDays: z.number().int().min(7).max(120) }),
  templates: z.object({
    reservation: z.string().max(600),
    waitlistReady: z.string().max(600),
    birthday: z.string().max(600),
    winback: z.string().max(600),
    feedback: z.string().max(600),
  }),
} as const;

export type SettingKey = keyof typeof SETTINGS_SCHEMAS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS_SCHEMAS)[K]>;

export const DEFAULT_SETTINGS: { [K in SettingKey]: SettingValue<K> } = {
  brand: {
    name: "Kesar Kulhad Kitchen",
    shortName: "Kesar Kulhad",
    tagline: "Kanpur ka swaad, kulhad mein (DEMO brand)",
    legalName: "Kesar Kulhad Foods (DEMO legal name)",
    primaryColor: "#b45309",
    accentColor: "#0f766e",
    phone: "9000000000",
    email: "",
    website: "",
  },
  billing: {
    gstScheme: "regular",
    pricesIncludeTax: false,
    roundOff: true,
    defaultTaxGroupId: "gst5",
    cashierMaxDiscountPct: 10,
    serviceChargeEnabled: false,
    serviceChargeBp: 500,
    takeawayPacking: 0,
    deliveryCharge: 3000,
    billFooter: "Thank you! Visit again. Prices exclusive of GST. Service charge is not levied.",
    upiPayeeName: "Kesar Kulhad Kitchen",
    upiId: "kesarkulhad.demo@okaxis",
    cleaningAfterSettle: true,
  },
  taxGroups: [
    { id: "gst5", name: "GST 5% (restaurant service)", components: [{ label: "CGST", rateBp: 250 }, { label: "SGST", rateBp: 250 }] },
    { id: "gst18", name: "GST 18% (specified premises)", components: [{ label: "CGST", rateBp: 900 }, { label: "SGST", rateBp: 900 }] },
    { id: "nil", name: "Nil / exempt", components: [] },
  ],
  ops: {
    dayCutoffHour: 4,
    kdsWarnMin: 12,
    kdsLateMin: 20,
    qrOrderingEnabled: true,
    qrAutoAccept: false,
    aggregatorAcceptSeconds: 240,
    blockWhenNoStock: false,
    defaultFloat: 200000,
    lateGraceMin: 10,
  },
  aggregators: { swiggy: { enabled: true, commissionPct: 22 }, zomato: { enabled: true, commissionPct: 23 } },
  loyalty: { enabled: true, earnPer100: 2, pointValuePaise: 100, minRedeemPoints: 50, maxRedeemPct: 20 },
  reasons: {
    cancel: ["Guest changed mind", "Wrong item punched", "Item not available", "Taking too long", "Duplicate entry"],
    discount: ["Regular guest", "Owner's guest", "Complaint / service recovery", "Festival offer", "Staff meal", "Corporate tie-up"],
    wastage: ["Spoiled / expired", "Burnt / over-cooked", "Returned by guest", "Spilled / dropped", "Trial / staff tasting", "Over-production"],
    nc: ["Owner's guest", "Complaint / service recovery", "Staff meal", "Tasting"],
    reject: ["Item out of stock", "Kitchen overloaded", "Closing soon", "Outside delivery area"],
    void: ["Wrong bill", "Guest walked out", "Duplicate bill", "Test bill"],
  },
  shifts: [
    { id: "morning", name: "Morning", start: "10:00", end: "16:30" },
    { id: "evening", name: "Evening", start: "16:00", end: "23:30" },
    { id: "full", name: "Full day", start: "11:00", end: "23:00" },
  ],
  ai: { enabled: true, forecastBufferPct: 10, anomalyLookbackDays: 30 },
  templates: {
    reservation: "Hi {name}, your table for {party} at {restaurant} is confirmed for {when}. See you soon! Reply here to change.",
    waitlistReady: "Hi {name}, your table at {restaurant} is ready. Please come to the host desk in the next 10 minutes.",
    birthday: "Happy birthday {name}! 🎉 Celebrate with us at {restaurant}: show this message for a complimentary dessert this week.",
    winback: "Hi {name}, we miss you at {restaurant}! Your {points} loyalty points are waiting. See you soon?",
    feedback: "Hi {name}, thank you for dining at {restaurant} today. How was your meal? Your feedback helps us improve.",
  },
};

const cache = new Map<SettingKey, { value: unknown; until: number }>();
const TTL = 30_000;

export async function getSetting<K extends SettingKey>(db: Executor, key: K): Promise<SettingValue<K>> {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value as SettingValue<K>;
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  // Merge with defaults so fields added in later versions always have a value.
  const def = DEFAULT_SETTINGS[key];
  const value = (row ? (Array.isArray(def) ? row.value : { ...(def as object), ...(row.value as object) }) : def) as SettingValue<K>;
  cache.set(key, { value, until: Date.now() + TTL });
  return value;
}

export async function getSettings<K extends SettingKey>(db: Executor, keys: K[]): Promise<{ [P in K]: SettingValue<P> }> {
  const values = await Promise.all(keys.map((k) => getSetting(db, k)));
  return Object.fromEntries(keys.map((k, i) => [k, values[i]])) as { [P in K]: SettingValue<P> };
}

export async function saveSetting<K extends SettingKey>(db: Executor, key: K, value: SettingValue<K>) {
  const parsed = SETTINGS_SCHEMAS[key].parse(value);
  await db
    .insert(settings)
    .values({ key, value: parsed })
    .onConflictDoUpdate({ target: settings.key, set: { value: parsed, updatedAt: new Date() } });
  cache.delete(key);
}

export function clearSettingsCache() {
  cache.clear();
}
