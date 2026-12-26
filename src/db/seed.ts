/**
 * DEMO dataset: fictional "Kesar Kulhad Kitchen", two Kanpur outlets, ~124 menu items with
 * recipes, staff for every role, ~60 days of orders/KOTs/bills/payments, stock history, guests,
 * reservations, reviews and a live service in progress. Names are invented; guest, supplier and
 * outlet phones use 5000… (never an Indian mobile); GSTIN and FSSAI numbers are placeholders.
 * Deterministic (seeded PRNG) and placed relative to `now`: today has a finished lunch, then tables
 * open for 10 to 70 minutes.
 */
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import type { DB } from "./index";
import * as s from "./schema";
import { computeBill } from "@/lib/billing-math";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { addDays, businessDate, financialYear, istDate, istHour, istInstant, shortFY, weekday } from "@/lib/time";
import { ADDON_GROUPS, ADDON_RECIPES, INGREDIENTS, MENU, SUPPLIERS } from "./demo-menu";

export const DEMO_PASSWORDS = {
  owner: "Owner@2026",
  manager: "Manager@2026",
  captain: "Captain@2026",
  cashier: "Cashier@2026",
  kitchen: "Kitchen@2026",
  inventory: "Inventory@2026",
} as const;

function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ins<T extends { $inferInsert: unknown }> = T["$inferInsert"];
const uid = () => crypto.randomUUID();
const r3 = (n: number) => Math.round(n * 1000) / 1000;

async function bulk<T extends Parameters<DB["insert"]>[0]>(db: DB, table: T, rows: unknown[], size = 400) {
  for (let i = 0; i < rows.length; i += size) await db.insert(table).values(rows.slice(i, i + size) as never);
}

/** Ids kept across a demo reset, so logins, sessions and printed table QR codes keep working. */
export type Reuse = { outlets: Map<string, string>; tables: Map<string, string>; users: Map<string, string> };

export async function seed(db: DB, opts: { days?: number; live?: boolean; now?: Date; reuse?: Reuse } = {}): Promise<{ skipped: boolean; bills: number }> {
  const reuse = opts.reuse;
  const existing = await db.select({ n: sql<number>`count(*)::int` }).from(s.users);
  if (!reuse && (existing[0]?.n ?? 0) > 0) return { skipped: true, bills: 0 };
  const rnd = prng(20261130);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  const chance = (p: number) => rnd() < p;
  const now = opts.now ?? new Date();
  const DAYS = opts.days ?? 60;
  const live = opts.live ?? true;
  const cutoff = DEFAULT_SETTINGS.ops.dayCutoffHour;
  const today = businessDate(now, cutoff);
  const MIN = 60_000;
  const notAfterNow = (d: Date) => (d > now ? now : d);

  // ---------- Settings ----------
  await db.insert(s.settings).values(Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({ key, value }))).onConflictDoNothing();

  // ---------- Outlets, floors, tables, stations ----------
  const swn = { id: reuse?.outlets.get("SWN") ?? uid(), name: "Swaroop Nagar", code: "SWN", address: "117/A, Swaroop Nagar Main Road, Kanpur 208002 (DEMO address)", phone: "5000010001", gstin: "09AAAAA0000A1Z5", fssai: "10000000000001", fssaiExpiry: addDays(today, 45), billPrefix: "SWN", stateCode: "09", upiId: "kesarkulhad.swn@invalid" };
  const kkd = { id: reuse?.outlets.get("KKD") ?? uid(), name: "Kakadeo", code: "KKD", address: "Shop 4, Kakadeo Market, Kanpur 208025 (DEMO address)", phone: "5000010002", gstin: "09AAAAA0000A1Z5", fssai: "10000000000002", fssaiExpiry: addDays(today, 300), billPrefix: "KKD", stateCode: "09", upiId: "kesarkulhad.kkd@invalid" };
  for (const [o, age] of [[swn, 400], [kkd, 300]] as const) {
    const { id, ...details } = o;
    await db.insert(s.outlets).values({ id, ...details, createdAt: new Date(now.getTime() - age * 86400_000) }).onConflictDoUpdate({ target: s.outlets.code, set: { ...details, active: true } });
  }
  const floorDefs = [
    { outlet: swn.id, name: "Ground floor", tables: [["T1", 2], ["T2", 4], ["T3", 4], ["T4", 4], ["T5", 6], ["T6", 4], ["T7", 8]] },
    { outlet: swn.id, name: "First floor (AC)", tables: [["F1", 4], ["F2", 4], ["F3", 6], ["F4", 2], ["F5", 10]] },
    { outlet: kkd.id, name: "Main hall", tables: [["K1", 2], ["K2", 4], ["K3", 4], ["K4", 4], ["K5", 6], ["K6", 2]] },
    { outlet: kkd.id, name: "Outdoor", tables: [["O1", 4], ["O2", 4]] },
  ] as const;
  const tablesByOutlet = new Map<string, { id: string; name: string; seats: number }[]>();
  let fi = 0;
  for (const f of floorDefs) {
    const floorId = uid();
    await db.insert(s.floors).values({ id: floorId, outletId: f.outlet, name: f.name, sort: fi++ });
    const code = f.outlet === swn.id ? "SWN" : "KKD";
    const rows = f.tables.map(([name, seats], i) => ({ id: reuse?.tables.get(`${code}/${name}`) ?? uid(), outletId: f.outlet, floorId, name, seats, sort: i }));
    await db.insert(s.tables).values(rows);
    tablesByOutlet.set(f.outlet, [...(tablesByOutlet.get(f.outlet) ?? []), ...rows]);
  }
  await db.insert(s.stations).values([
    { outletId: swn.id, code: "KITCHEN", name: "Main kitchen", printerName: "Kitchen printer (80 mm)", isDefault: true },
    { outletId: swn.id, code: "TANDOOR", name: "Tandoor", printerName: "Tandoor printer (80 mm)" },
    { outletId: swn.id, code: "CHINESE", name: "Chinese / wok", printerName: "Wok printer (58 mm)", paperWidth: 58 },
    { outletId: swn.id, code: "SOUTH", name: "South Indian counter", printerName: "Dosa counter (58 mm)", paperWidth: 58 },
    { outletId: swn.id, code: "BEV", name: "Beverages & desserts", printerName: "Counter printer (58 mm)", paperWidth: 58 },
    { outletId: kkd.id, code: "KITCHEN", name: "Kitchen", printerName: "Kitchen printer (80 mm)", isDefault: true },
    { outletId: kkd.id, code: "TANDOOR", name: "Tandoor", printerName: "Tandoor printer (80 mm)" },
    { outletId: kkd.id, code: "BEV", name: "Counter", printerName: "Counter printer (58 mm)", paperWidth: 58 },
  ]);

  // ---------- Suppliers & ingredients ----------
  const supplierIds = new Map(SUPPLIERS.map((x) => [x.key, uid()]));
  await db.insert(s.suppliers).values(SUPPLIERS.map((x) => ({ id: supplierIds.get(x.key)!, name: x.name, phone: x.phone })));
  const ingId = new Map(INGREDIENTS.map((i) => [i.key, uid()]));
  const ingCost = new Map(INGREDIENTS.map((i) => [i.key, Math.round(i.cost * 100)]));
  await db.insert(s.ingredients).values(
    INGREDIENTS.map((i) => ({ id: ingId.get(i.key)!, name: i.name, unit: i.unit, category: i.cat, costPerUnit: ingCost.get(i.key)!, reorderLevel: i.reorder, parLevel: i.par, packSize: i.pack, leadDays: i.lead, supplierId: supplierIds.get(i.supplier)! })),
  );

  // ---------- Menu ----------
  type MItem = { id: string; code: string; name: string; price: number; type: "veg" | "nonveg" | "egg"; pop: number; cat: string; station: string; variants: { id: string; name: string; price: number; f: number }[]; recipe: [string, number][]; addonGroups: string[]; packing: number };
  const items: MItem[] = [];
  const catRows: Ins<typeof s.menuCategories>[] = [];
  MENU.forEach((c, ci) => {
    const catId = uid();
    catRows.push({ id: catId, name: c.name, stationCode: c.station, sort: ci });
    for (const it of c.items) {
      items.push({
        id: uid(),
        code: it.code,
        name: it.name,
        price: it.price * 100,
        type: it.type,
        pop: it.pop,
        cat: catId,
        station: c.station,
        variants: (it.v ?? []).map(([name, price, f]) => ({ id: uid(), name, price: price * 100, f })),
        recipe: it.r,
        addonGroups: it.addons ?? [],
        packing: it.pack ?? (["Beverages", "Desserts"].includes(c.name) ? 500 : 1000),
      });
    }
  });
  await db.insert(s.menuCategories).values(catRows);
  const descOf = new Map(MENU.flatMap((c) => c.items.map((i) => [i.code, i.desc ?? ""] as const)));
  const prepOf = new Map(MENU.flatMap((c) => c.items.map((i) => [i.code, i.prep ?? (c.station === "BEV" ? 4 : 15)] as const)));
  await bulk(
    db,
    s.menuItems,
    items.map((it, i) => ({ id: it.id, categoryId: it.cat, name: it.name, shortCode: it.code, description: descOf.get(it.code) ?? "", foodType: it.type, price: it.price, prepMinutes: prepOf.get(it.code) ?? 15, packingCharge: it.packing, sort: i, onAggregators: !it.code.startsWith("BV11") })),
  );
  await bulk(db, s.itemVariants, items.flatMap((it) => it.variants.map((v, i) => ({ id: v.id, itemId: it.id, name: v.name, price: v.price, recipeFactor: v.f, sort: i }))));
  const groupIds = new Map<string, string>();
  const addonIdByName = new Map<string, string>();
  for (const g of ADDON_GROUPS) {
    const gid = uid();
    groupIds.set(g.key, gid);
    await db.insert(s.addonGroups).values({ id: gid, name: g.name, minSelect: g.min, maxSelect: g.max });
    const rows = g.addons.map(([name, price, ft]) => {
      const id = uid();
      addonIdByName.set(name, id);
      return { id, groupId: gid, name, price: price * 100, foodType: ft };
    });
    await db.insert(s.addons).values(rows);
  }
  await bulk(db, s.itemAddonGroups, items.flatMap((it) => it.addonGroups.map((g) => ({ itemId: it.id, groupId: groupIds.get(g)! }))));
  await bulk(db, s.recipeLines, [
    ...items.flatMap((it) => it.recipe.map(([k, q]) => ({ itemId: it.id, ingredientId: ingId.get(k)!, qty: q }))),
    ...Object.entries(ADDON_RECIPES).flatMap(([name, lines]) => lines.map(([k, q]) => ({ addonId: addonIdByName.get(name)!, ingredientId: ingId.get(k)!, qty: q }))),
  ]);
  // Per-outlet availability: Kakadeo does not serve mutton or fish; one price override; Fish Curry 86'd at Swaroop Nagar today.
  const byCode = new Map(items.map((i) => [i.code, i]));
  const kkdOff = ["TN04", "TN05", "MN05", "MN06", "MN08", "MN10", "RB06"];
  await db.insert(s.itemOutlets).values([
    ...kkdOff.map((c) => ({ itemId: byCode.get(c)!.id, outletId: kkd.id, available: false })),
    { itemId: byCode.get("SI02")!.id, outletId: kkd.id, available: true, priceOverride: 14900 },
    { itemId: byCode.get("MN08")!.id, outletId: swn.id, available: false },
  ]);

  // ---------- Staff ----------
  const hashes = Object.fromEntries(await Promise.all(Object.entries(DEMO_PASSWORDS).map(async ([k, v]) => [k, await bcrypt.hash(v, 10)]))) as Record<keyof typeof DEMO_PASSWORDS, string>;
  const staffDefs: { name: string; email: string | null; phone: string; role: s.Role; outlet: string | null }[] = [
    { name: "Rajat Kesarwani (Owner)", email: "owner@kesar.demo", phone: "9000020000", role: "owner", outlet: null },
    { name: "Neeraj Tiwari", email: "manager@kesar.demo", phone: "9000020001", role: "manager", outlet: swn.id },
    { name: "Shalini Mishra", email: "manager.kkd@kesar.demo", phone: "9000020002", role: "manager", outlet: kkd.id },
    { name: "Arun Kumar", email: "captain@kesar.demo", phone: "9000020011", role: "captain", outlet: swn.id },
    { name: "Sohan Lal", email: "captain2@kesar.demo", phone: "9000020012", role: "captain", outlet: swn.id },
    { name: "Vikram Yadav", email: "captain3@kesar.demo", phone: "9000020013", role: "captain", outlet: swn.id },
    { name: "Imran Ali", email: "captain.kkd@kesar.demo", phone: "9000020014", role: "captain", outlet: kkd.id },
    { name: "Deepa Singh", email: "captain2.kkd@kesar.demo", phone: "9000020015", role: "captain", outlet: kkd.id },
    { name: "Pankaj Gupta", email: "cashier@kesar.demo", phone: "9000020021", role: "cashier", outlet: swn.id },
    { name: "Mohit Arora", email: "cashier.kkd@kesar.demo", phone: "9000020022", role: "cashier", outlet: kkd.id },
    { name: "Head Chef Ramesh (KDS)", email: "kitchen@kesar.demo", phone: "9000020031", role: "kitchen", outlet: swn.id },
    { name: "Kakadeo Kitchen (KDS)", email: "kitchen.kkd@kesar.demo", phone: "9000020032", role: "kitchen", outlet: kkd.id },
    { name: "Suresh Pal (Store)", email: "inventory@kesar.demo", phone: "9000020041", role: "inventory", outlet: swn.id },
  ];
  const staff = staffDefs.map((d) => ({ id: reuse?.users.get(d.email!) ?? reuse?.users.get(d.phone) ?? uid(), ...d }));
  await db.insert(s.users).values(staff.map((u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, outletId: u.outlet, passwordHash: hashes[u.role as keyof typeof hashes] }))).onConflictDoNothing(); // existing accounts stay as they are
  const sid = (email: string) => staff.find((u) => u.email === email)!.id;
  const captains = { [swn.id]: [sid("captain@kesar.demo"), sid("captain2@kesar.demo"), sid("captain3@kesar.demo")], [kkd.id]: [sid("captain.kkd@kesar.demo"), sid("captain2.kkd@kesar.demo")] };
  const cashiers = { [swn.id]: [sid("cashier@kesar.demo"), sid("manager@kesar.demo")], [kkd.id]: [sid("cashier.kkd@kesar.demo"), sid("manager.kkd@kesar.demo")] };
  const sloppyCaptain = sid("captain3@kesar.demo");
  const generousCashier = sid("cashier.kkd@kesar.demo");

  // ---------- Guests ----------
  const FIRST = ["Aarav", "Vivaan", "Aditya", "Ananya", "Diya", "Ishaan", "Kabir", "Meera", "Riya", "Saanvi", "Arjun", "Kavya", "Nikhil", "Pooja", "Rohan", "Shreya", "Tanvi", "Uday", "Varun", "Yash", "Sakshi", "Harsh", "Nidhi", "Gaurav", "Pallavi", "Manish", "Ritu", "Sanjay", "Swati", "Abhishek"];
  const LAST = ["Demowala", "Testwala", "Samplekar", "Jalebiwala", "Chaiwala", "Masalani", "Paneerkar", "Ladduwala", "Samosawala", "Kulfiwala", "Parathawala", "Lassiwala", "Chutneykar", "Pakodiwala", "Halwakar", "Biryaniwala", "Dosawala", "Rotiwala", "Pickleson", "Tadkawala"];
  const custs = Array.from({ length: 420 }, (_, i) => ({
    id: uid(),
    phone: `50001${String(10000 + i).padStart(5, "0")}`,
    name: `${pick(FIRST)} ${pick(LAST)}`,
    birthday: chance(0.5) ? `19${70 + Math.floor(rnd() * 35)}-${String(1 + Math.floor(rnd() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rnd() * 28)).padStart(2, "0")}` : null,
    marketingOk: chance(0.6),
    visits: 0,
    spent: 0,
    points: 0,
    lastVisitAt: null as Date | null,
    weight: Math.pow(rnd(), 3),
  }));
  // A few birthdays this week, so the CRM list has something to show.
  for (let i = 0; i < 4; i++) custs[i].birthday = `1990-${addDays(today, i * 2).slice(5)}`;
  const custWeights = custs.map((c) => c.weight);
  const custTotal = custWeights.reduce((a, b) => a + b, 0);
  const pickCustomer = () => {
    let x = rnd() * custTotal;
    for (let i = 0; i < custs.length; i++) if ((x -= custWeights[i]) <= 0) return custs[i];
    return custs[custs.length - 1];
  };

  // ---------- Order history ----------
  const cfg = DEFAULT_SETTINGS;
  const HOURS: [number, number][] = [[11, 2], [12, 6], [13, 10], [14, 9], [15, 4], [16, 2], [17, 2], [18, 3], [19, 6], [20, 10], [21, 10], [22, 6], [23, 2]];
  const hourTotal = HOURS.reduce((a, [, w]) => a + w, 0);
  const pickHour = () => {
    let x = rnd() * hourTotal;
    for (const [h, w] of HOURS) if ((x -= w) <= 0) return h;
    return 20;
  };
  const DOW = [1.4, 0.85, 0.85, 0.9, 0.95, 1.1, 1.3];
  const catName = new Map(catRows.map((c) => [c.id!, c.name]));
  const groupOf = (it: MItem) => catName.get(it.cat)!;
  const pool = (outletId: string, f: (it: MItem) => boolean) => {
    const list = items.filter((it) => f(it) && !(outletId === kkd.id && kkdOff.includes(it.code)));
    const ws = list.map((it) => {
      let w = it.pop * it.pop;
      const g = groupOf(it);
      if (outletId === kkd.id && (g === "South Indian" || g.startsWith("Chinese") || g === "Beverages")) w *= 1.8;
      if (outletId === swn.id && g.startsWith("Tandoor")) w *= 1.3;
      return w;
    });
    const total = ws.reduce((a, b) => a + b, 0);
    return () => {
      let x = rnd() * total;
      for (let i = 0; i < list.length; i++) if ((x -= ws[i]) <= 0) return list[i];
      return list[list.length - 1];
    };
  };
  const pools = new Map<string, Record<string, () => MItem>>();
  for (const o of [swn.id, kkd.id]) {
    pools.set(o, {
      starter: pool(o, (it) => ["Soups", "Tandoor Starters (Veg)", "Tandoor Starters (Non-veg)", "Chinese Starters"].includes(groupOf(it))),
      main: pool(o, (it) => ["Main Course (Veg)", "Main Course (Non-veg)", "Thalis & Combos", "Rice & Biryani", "Chinese Mains", "South Indian"].includes(groupOf(it))),
      bread: pool(o, (it) => groupOf(it) === "Breads"),
      bev: pool(o, (it) => groupOf(it) === "Beverages"),
      dessert: pool(o, (it) => groupOf(it) === "Desserts"),
      side: pool(o, (it) => groupOf(it) === "Accompaniments"),
      any: pool(o, (it) => !["Accompaniments"].includes(groupOf(it))),
    });
  }

  const orders: Ins<typeof s.orders>[] = [];
  const oItems: Ins<typeof s.orderItems>[] = [];
  const kotRows: Ins<typeof s.kots>[] = [];
  const billRows: Ins<typeof s.bills>[] = [];
  const bItems: Ins<typeof s.billItems>[] = [];
  const pays: Ins<typeof s.payments>[] = [];
  const aggRows: Ins<typeof s.aggregatorOrders>[] = [];
  const ledger: Ins<typeof s.loyaltyLedger>[] = [];
  const counters = new Map<string, number>();
  const nextNo = (key: string) => {
    const v = (counters.get(key) ?? 0) + 1;
    counters.set(key, v);
    return v;
  };
  // Consumption per outlet per day (ingredient key → qty) for stock history.
  const usage = new Map<string, Map<string, number>>();
  const consume = (outletId: string, date: string, it: MItem, factor: number, qty: number) => {
    const k = `${outletId}|${date}`;
    const m = usage.get(k) ?? usage.set(k, new Map()).get(k)!;
    for (const [ing, q] of it.recipe) m.set(ing, (m.get(ing) ?? 0) + q * factor * qty);
  };

  type Line = { it: MItem; qty: number; variant: MItem["variants"][number] | null; addons: { id: string; name: string; price: number }[] };
  const buildLines = (outletId: string, type: string, guests: number): Line[] => {
    const p = pools.get(outletId)!;
    const out: Line[] = [];
    const add = (it: MItem, qty: number) => {
      const variant = it.variants.length ? (chance(0.35) ? it.variants[0] : it.variants[it.variants.length - 1]) : null;
      const ex = out.find((l) => l.it.id === it.id && l.variant?.id === variant?.id);
      if (ex) ex.qty += qty;
      else out.push({ it, qty, variant, addons: [] });
    };
    if (type === "dine_in") {
      if (chance(0.6)) add(p.starter(), 1);
      const mains = Math.max(1, Math.round(guests / 2 + (rnd() - 0.5)));
      for (let i = 0; i < mains; i++) add(p.main(), 1);
      if (out.some((l) => ["Main Course (Veg)", "Main Course (Non-veg)"].includes(groupOf(l.it)))) add(p.bread(), Math.max(2, Math.round(guests * 1.6)));
      if (chance(0.5)) add(p.bev(), Math.max(1, Math.round(guests * 0.7)));
      if (chance(0.25)) add(p.dessert(), Math.max(1, Math.round(guests / 2)));
      if (chance(0.3)) add(p.side(), 1);
    } else {
      const n = 1 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) add(p.any(), 1);
      if (out.some((l) => ["Main Course (Veg)", "Main Course (Non-veg)"].includes(groupOf(l.it)))) add(p.bread(), 2 + Math.floor(rnd() * 3));
    }
    return out;
  };

  const groupsById = new Map(ADDON_GROUPS.map((g) => [g.key, g]));
  const addAddons = (l: Line) => {
    for (const gk of l.it.addonGroups) {
      if (!chance(0.15)) continue;
      const g = groupsById.get(gk)!;
      const [name, price] = pick(g.addons);
      l.addons.push({ id: addonIdByName.get(name)!, name, price: price * 100 });
    }
  };

  const genOrder = (o: { outletId: string; date: string; at: Date; type: s.OrderType; source: s.OrderSource; tableId: string | null; guests: number; status: "settled" | "open" | "billed"; kotStatus?: "new" | "preparing" | "ready" | "served" }) => {
    const orderId = uid();
    const lines = buildLines(o.outletId, o.type, o.guests);
    lines.forEach(addAddons);
    const captain = o.type === "dine_in" ? pick(captains[o.outletId]) : null;
    const cashier = pick(cashiers[o.outletId]);
    const customer = (o.type === "dine_in" && chance(0.4)) || (o.type === "takeaway" && chance(0.3)) ? pickCustomer() : null;
    const number = nextNo(`ord:${o.outletId}:${o.date}`);
    orders.push({ id: orderId, outletId: o.outletId, number, businessDate: o.date, type: o.type, source: o.source, tableId: o.tableId, guests: o.guests, captainId: captain, customerId: customer?.id ?? null, status: o.status, createdBy: captain ?? cashier, createdAt: o.at, closedAt: o.status === "settled" ? new Date(o.at.getTime() + (o.type === "dine_in" ? 45 + rnd() * 30 : 15 + rnd() * 10) * 60_000) : null, customerName: o.source === "swiggy" || o.source === "zomato" ? pick(["Demo Guest A.", "Demo Guest B.", "Demo Guest C.", "Demo Guest D."]) : "" });
    // KOTs per station.
    const stationsHere = o.outletId === swn.id ? ["KITCHEN", "TANDOOR", "CHINESE", "SOUTH", "BEV"] : ["KITCHEN", "TANDOOR", "BEV"];
    const kotByStation = new Map<string, string>();
    const lineRows: Ins<typeof s.orderItems>[] = [];
    for (const l of lines) {
      const st = stationsHere.includes(l.it.station) ? l.it.station : "KITCHEN";
      let kotId = kotByStation.get(st);
      if (!kotId) {
        kotId = uid();
        kotByStation.set(st, kotId);
        const ks = o.kotStatus ?? "served";
        const created = new Date(o.at.getTime() + 2 * 60_000);
        kotRows.push({ id: kotId, outletId: o.outletId, orderId, businessDate: o.date, number: nextNo(`kot:${o.outletId}:${o.date}`), stationCode: st, status: ks, createdBy: captain ?? cashier, createdAt: created, startedAt: ks === "new" ? null : new Date(created.getTime() + 2 * 60_000), readyAt: ks === "served" || ks === "ready" ? new Date(created.getTime() + (8 + rnd() * 14) * 60_000) : null, printedCount: 1 });
      }
      const unitPrice = l.variant?.price ?? (o.outletId === kkd.id && l.it.code === "SI02" ? 14900 : l.it.price);
      const addonTotal = l.addons.reduce((a, b) => a + b.price, 0);
      // Leakage story: one captain cancels after KOT far more often than the others.
      const cancelP = captain === sloppyCaptain ? 0.09 : 0.012;
      const cancelled = o.status === "settled" && chance(cancelP);
      const nc = !cancelled && o.status === "settled" && chance(0.004);
      lineRows.push({ id: uid(), orderId, itemId: l.it.id, variantId: l.variant?.id ?? null, name: l.it.name, variantName: l.variant?.name ?? "", qty: l.qty, unitPrice, addons: l.addons, addonTotal, stationCode: st, taxGroupId: "gst5", kotId, status: cancelled ? "cancelled" : o.kotStatus === "ready" ? "ready" : o.kotStatus === "new" || o.kotStatus === "preparing" ? "sent" : "served", cancelReason: cancelled ? pick(cfg.reasons.cancel) : "", cancelledBy: cancelled ? captain : null, cancelledAfterKot: cancelled, complimentary: nc, ncReason: nc ? pick(cfg.reasons.nc) : "", stockDeducted: true, createdBy: captain ?? cashier, createdAt: o.at });
      consume(o.outletId, o.date, l.it, l.variant?.f ?? 1, l.qty);
      for (const a of l.addons) for (const [ing, q] of ADDON_RECIPES[a.name] ?? []) {
        const k = `${o.outletId}|${o.date}`;
        const m = usage.get(k)!;
        m.set(ing, (m.get(ing) ?? 0) + q * l.qty);
      }
    }
    oItems.push(...lineRows);
    if (o.status === "open") return { orderId, total: 0 };
    // Bill.
    const live = lineRows.filter((r) => r.status !== "cancelled");
    if (!live.length) {
      orders[orders.length - 1].status = "cancelled";
      return { orderId, total: 0 };
    }
    const mode = o.source === "swiggy" || o.source === "zomato" ? "eco_9_5" : "gst";
    const takeaway = o.type !== "dine_in";
    const packing = takeaway && o.type !== "online" ? live.reduce((a, r) => a + (byCode.get(items.find((i) => i.id === r.itemId)!.code)!.packing) * r.qty, 0) : 0;
    const generous = cashier === generousCashier;
    const discPct = mode === "gst" && chance(generous ? 0.25 : 0.06) ? (generous ? pick([10, 10, 15]) : pick([5, 10])) : 0;
    const amounts = live.map((r) => (r.complimentary ? 0 : (r.unitPrice + (r.addonTotal ?? 0)) * r.qty));
    const sub = amounts.reduce((a, b) => a + b, 0);
    const discount = Math.round((sub * discPct) / 100);
    const res = computeBill({ lines: amounts.map((a) => ({ amount: a, taxGroupId: "gst5" })), discount, packing, mode, inclusive: false, roundOff: true, taxGroups: cfg.taxGroups, defaultTaxGroupId: "gst5" });
    const fy = financialYear(o.date);
    const outletCode = o.outletId === swn.id ? "SWN" : "KKD";
    const billId = uid();
    const settledAt = new Date(Math.min(o.at.getTime() + (takeaway ? 12 : 50 + rnd() * 25) * MIN, now.getTime() - 2 * MIN));
    billRows.push({ id: billId, outletId: o.outletId, orderId, number: `${outletCode}/${shortFY(o.date)}/${String(nextNo(`bill:${o.outletId}:${fy}`)).padStart(5, "0")}`, businessDate: o.date, customerId: customer?.id ?? null, subtotal: res.subtotal, discount: res.discount, discountReason: discount ? pick(cfg.reasons.discount) : "", discountBy: discount ? cashier : null, packing: res.packing, taxable: res.taxable, taxTotal: res.taxTotal, taxes: res.taxes, roundOff: res.roundOff, total: res.total, paid: o.status === "settled" ? res.total : 0, status: o.status === "settled" ? "settled" : "open", taxMode: mode, printedCount: chance(0.03) ? 2 : 1, createdBy: cashier, createdAt: new Date(settledAt.getTime() - 5 * 60_000), settledAt: o.status === "settled" ? settledAt : null });
    live.forEach((r, i) => bItems.push({ billId, orderItemId: r.id!, name: r.variantName ? `${r.name} (${r.variantName})` : r.name, qty: r.qty, unitPrice: r.unitPrice + (r.addonTotal ?? 0), amount: amounts[i], taxGroupId: "gst5" }));
    if (o.status === "settled") {
      if (mode === "eco_9_5") pays.push({ billId, outletId: o.outletId, businessDate: o.date, mode: "online", amount: res.total, reference: o.source, createdBy: cashier, at: settledAt });
      else {
        const r = rnd();
        const m: s.PayMode = takeaway ? (r < 0.4 ? "cash" : "upi") : r < 0.33 ? "cash" : r < 0.85 ? "upi" : "card";
        if (chance(0.05) && res.total > 50000) {
          const cash = Math.round(res.total / 2 / 100) * 100;
          pays.push({ billId, outletId: o.outletId, businessDate: o.date, mode: "cash", amount: cash, createdBy: cashier, at: settledAt }, { billId, outletId: o.outletId, businessDate: o.date, mode: "upi", amount: res.total - cash, reference: `UPI${Math.floor(rnd() * 1e9)}`, createdBy: cashier, at: settledAt });
        } else pays.push({ billId, outletId: o.outletId, businessDate: o.date, mode: m, amount: res.total, reference: m === "upi" ? `UPI${Math.floor(rnd() * 1e9)}` : "", createdBy: cashier, at: settledAt });
      }
      if (customer) {
        customer.visits++;
        customer.spent += res.total;
        customer.lastVisitAt = settledAt;
        const earned = Math.floor(res.total / 10000) * cfg.loyalty.earnPer100;
        if (earned) {
          customer.points += earned;
          ledger.push({ customerId: customer.id, billId, points: earned, kind: "earn", note: "", at: settledAt });
        }
      }
    }
    if (mode === "eco_9_5") {
      const acc = new Date(o.at.getTime() + (30 + rnd() * 90) * 1000);
      aggRows.push({ outletId: o.outletId, platform: o.source as "swiggy" | "zomato", externalId: `${o.source === "swiggy" ? "SW" : "ZO"}${outletCode}${o.date.replace(/-/g, "")}${number}`, status: "delivered", items: live.map((r) => ({ code: items.find((i) => i.id === r.itemId)!.code, name: r.name, qty: r.qty, price: r.unitPrice, variant: r.variantName || undefined })), customerName: orders[orders.length - 1].customerName ?? "", itemTotal: res.subtotal, platformFee: Math.round((res.subtotal * cfg.aggregators[o.source as "swiggy" | "zomato"].commissionPct) / 100), acceptBy: new Date(o.at.getTime() + 240_000), prepMinutes: 20, riderName: "Rider", orderId, receivedAt: o.at, acceptedAt: acc, readyAt: new Date(acc.getTime() + (14 + rnd() * 12) * 60_000), pickedAt: new Date(acc.getTime() + (20 + rnd() * 12) * 60_000) });
    }
    return { orderId, total: res.total };
  };

  // Today (relative to `now`): a lunch service that is over, then early bills of the current service.
  const lunchEnd = Math.min(istInstant(today, "15:30").getTime(), now.getTime() - 150 * MIN);
  const window = (from: number, to: number) => new Date(from + rnd() * (to - from));
  for (let d = DAYS; d >= 0; d--) {
    const date = addDays(today, -d);
    const dow = weekday(date);
    for (const outletId of [swn.id, kkd.id]) {
      const base = outletId === swn.id ? 105 : 80;
      const trend = 0.92 + (0.16 * (DAYS - d)) / Math.max(1, DAYS);
      let n = Math.round(base * DOW[dow] * trend * (0.9 + rnd() * 0.2));
      const lunch = Math.round(n * 0.42);
      if (d === 0) n = lunch + Math.round(n * 0.23);
      const tbls = tablesByOutlet.get(outletId)!;
      for (let k = 0; k < n; k++) {
        let at: Date;
        if (d === 0) at = k < lunch ? window(lunchEnd - 180 * MIN, lunchEnd) : window(now.getTime() - 145 * MIN, now.getTime() - 80 * MIN);
        else at = istInstant(date, `${String(pickHour()).padStart(2, "0")}:${String(Math.floor(rnd() * 60)).padStart(2, "0")}`);
        const r = rnd();
        const kkdMix = outletId === kkd.id;
        const type: s.OrderType = r < (kkdMix ? 0.45 : 0.58) ? "dine_in" : r < (kkdMix ? 0.65 : 0.72) ? "takeaway" : "online";
        const source: s.OrderSource = type === "online" ? (chance(0.5) ? "swiggy" : "zomato") : type === "dine_in" ? "captain" : "pos";
        const t = type === "dine_in" ? pick(tbls) : null;
        genOrder({ outletId, date, at, type, source, tableId: t?.id ?? null, guests: t ? Math.max(1, Math.min(t.seats, 1 + Math.floor(rnd() * t.seats))) : 0, status: "settled" });
      }
    }
  }

  // Live service right now (today): running tables with KOTs in every state, one printed bill.
  if (live) {
    const liveAt = (minAgo: number) => new Date(now.getTime() - minAgo * 60_000);
    const swnT = tablesByOutlet.get(swn.id)!;
    const kkdT = tablesByOutlet.get(kkd.id)!;
    const plan: [string, string, number, "new" | "preparing" | "ready" | "served", "open" | "billed", number][] = [
      [swn.id, swnT[0].id, 2, "new", "open", 10],
      [swn.id, swnT[1].id, 4, "preparing", "open", 18],
      [swn.id, swnT[4].id, 5, "ready", "open", 34],
      [swn.id, swnT[2].id, 3, "served", "billed", 68],
      [swn.id, swnT[7].id, 4, "served", "open", 52],
      [swn.id, swnT[8].id, 4, "preparing", "open", 14],
      [kkd.id, kkdT[0].id, 2, "preparing", "open", 22],
      [kkd.id, kkdT[2].id, 3, "new", "open", 11],
      [kkd.id, kkdT[4].id, 5, "served", "open", 61],
    ];
    for (const [outletId, tableId, guests, ks, status, ago] of plan) genOrder({ outletId, date: today, at: liveAt(ago), type: "dine_in", source: "captain", tableId, guests, status, kotStatus: ks });
  }

  await bulk(db, s.customers, custs.map((c) => ({ id: c.id, phone: c.phone, name: c.name, birthday: c.birthday, marketingOk: c.marketingOk, visits: c.visits, spent: c.spent, points: c.points, lastVisitAt: c.lastVisitAt })), 400);
  await bulk(db, s.orders, orders);
  await bulk(db, s.kots, kotRows);
  await bulk(db, s.orderItems, oItems, 300);
  await bulk(db, s.bills, billRows, 300);
  await bulk(db, s.billItems, bItems, 500);
  await bulk(db, s.payments, pays, 500);
  await bulk(db, s.aggregatorOrders, aggRows, 300);

  await bulk(db, s.loyaltyLedger, ledger, 500);

  // ---------- Stock history: opening, daily consumption, wastage, purchases ----------
  const moves: Ins<typeof s.stockMoves>[] = [];
  const purchasesRows: Ins<typeof s.purchases>[] = [];
  const purchaseLinesRows: Ins<typeof s.purchaseLines>[] = [];
  const invUser = sid("inventory@kesar.demo");
  const ingByKey = new Map(INGREDIENTS.map((i) => [i.key, i]));
  for (const outletId of [swn.id, kkd.id]) {
    const scale = outletId === swn.id ? 1 : 0.8;
    const stockMap = new Map(INGREDIENTS.map((i) => [i.key, r3(i.par * scale * 1.5)]));
    const startDate = addDays(today, -DAYS - 1);
    for (const [k, q] of stockMap) moves.push({ outletId, ingredientId: ingId.get(k)!, qty: q, kind: "opening", unitCost: ingCost.get(k)!, refType: "seed", reason: "Opening stock", businessDate: startDate, by: invUser, at: istInstant(startDate, "10:00") });
    for (let d = DAYS; d >= 0; d--) {
      const date = addDays(today, -d);
      const u = usage.get(`${outletId}|${date}`) ?? new Map();
      for (const [k, q] of u) {
        const qq = r3(q);
        stockMap.set(k, r3((stockMap.get(k) ?? 0) - qq));
        moves.push({ outletId, ingredientId: ingId.get(k)!, qty: -qq, kind: "sale", unitCost: ingCost.get(k)!, refType: "seed-day", refId: date, reason: "Sales (daily total, demo history)", businessDate: date, by: null, at: notAfterNow(istInstant(date, "23:30")) });
      }
      // Wastage on perishables.
      for (const k of ["paneer", "cream", "milk", "tomato", "spinach", "chicken", "curd", "batter"]) {
        if (!chance(0.35)) continue;
        const ing = ingByKey.get(k)!;
        const q = r3(Math.max(0.05, ing.par * scale * (0.01 + rnd() * 0.03)) * (ing.unit === "pc" ? 1 : 1));
        stockMap.set(k, r3(stockMap.get(k)! - q));
        moves.push({ outletId, ingredientId: ingId.get(k)!, qty: -q, kind: "wastage", unitCost: ingCost.get(k)!, refType: "manual", reason: pick(cfg.reasons.wastage), businessDate: date, by: invUser, at: notAfterNow(istInstant(date, "22:30")) });
      }
      // Morning purchases for anything below reorder level (not on the last day, so some items show as low now).
      if (d === 0) continue;
      const bySupplier = new Map<string, { k: string; q: number }[]>();
      for (const ing of INGREDIENTS) {
        const cur = stockMap.get(ing.key)!;
        if (cur > ing.reorder * scale * 1.3) continue;
        const want = ing.par * scale * 1.2 - cur;
        const q = r3(Math.ceil(want / ing.pack) * ing.pack);
        if (q <= 0) continue;
        (bySupplier.get(ing.supplier) ?? bySupplier.set(ing.supplier, []).get(ing.supplier)!).push({ k: ing.key, q });
      }
      for (const [sup, lines] of bySupplier) {
        const pid = uid();
        const pdate = addDays(date, 1);
        let subtotal = 0;
        for (const l of lines) {
          const cost = Math.round(ingCost.get(l.k)! * (0.95 + rnd() * 0.1));
          const amount = Math.round(l.q * cost);
          subtotal += amount;
          purchaseLinesRows.push({ purchaseId: pid, ingredientId: ingId.get(l.k)!, qty: l.q, unitCost: cost, amount });
          stockMap.set(l.k, r3(stockMap.get(l.k)! + l.q));
          moves.push({ outletId, ingredientId: ingId.get(l.k)!, qty: l.q, kind: "purchase", unitCost: cost, refType: "purchase", refId: pid, businessDate: pdate, by: invUser, at: notAfterNow(istInstant(pdate, "09:30")) });
        }
        const tax = sup === "grocery" || sup === "bev" ? Math.round(subtotal * 0.05) : 0;
        purchasesRows.push({ id: pid, outletId, supplierId: supplierIds.get(sup)!, invoiceNo: `INV-${pdate.replace(/-/g, "").slice(2)}-${Math.floor(rnd() * 900 + 100)}`, date: pdate, subtotal, tax, total: subtotal + tax, by: invUser, createdAt: notAfterNow(istInstant(pdate, "09:30")) });
      }
    }
    // Make the "low stock" story visible.
    if (outletId === kkd.id) stockMap.set("paneer", 2.4);
    if (outletId === swn.id) stockMap.set("cream", 1.8);
    for (const i of INGREDIENTS) stockMap.set(i.key, r3(Math.max(stockMap.get(i.key)!, i.reorder * scale * 0.4))); // never negative on screen
    await bulk(db, s.stock, [...stockMap].map(([k, q]) => ({ outletId, ingredientId: ingId.get(k)!, qty: q })), 200);
  }
  await bulk(db, s.purchases, purchasesRows, 300);
  await bulk(db, s.purchaseLines, purchaseLinesRows, 500);
  await bulk(db, s.stockMoves, moves, 500);

  // ---------- Day closes & cash float for past days ----------
  const closes: Ins<typeof s.dayCloses>[] = [];
  const floats: Ins<typeof s.cashMoves>[] = [];
  for (let d = DAYS; d >= 1; d--) {
    const date = addDays(today, -d);
    for (const outletId of [swn.id, kkd.id]) {
      const cash = pays.filter((p) => p.outletId === outletId && p.businessDate === date && p.mode === "cash").reduce((a, p) => a + p.amount, 0);
      const expected = cfg.ops.defaultFloat + cash;
      const variance = chance(0.15) ? -Math.round(rnd() * 30) * 1000 : 0;
      floats.push({ outletId, businessDate: date, kind: "float", amount: cfg.ops.defaultFloat, reason: "Opening float", by: cashiers[outletId][0], at: istInstant(date, "10:30") });
      closes.push({ outletId, businessDate: date, totals: { cash }, expectedCash: expected, countedCash: expected + variance, variance, note: variance ? "Short, will check CCTV" : "", closedBy: cashiers[outletId][1], closedAt: istInstant(addDays(date, 1), "00:15") });
    }
  }
  for (const outletId of [swn.id, kkd.id]) floats.push({ outletId, businessDate: today, kind: "float", amount: cfg.ops.defaultFloat, reason: "Opening float", by: cashiers[outletId][0], at: notAfterNow(istInstant(today, "10:30")) });
  await bulk(db, s.dayCloses, closes, 200);
  await bulk(db, s.cashMoves, floats, 300);

  // ---------- Attendance & roster (last 14 days + next 7) ----------
  const att: Ins<typeof s.attendance>[] = [];
  const ros: Ins<typeof s.roster>[] = [];
  for (let d = 14; d >= -7; d--) {
    const date = addDays(today, -d);
    staff.forEach((u, i) => {
      if (u.role === "owner") return;
      const shift = u.role === "kitchen" || u.role === "inventory" ? "morning" : i % 2 ? "evening" : "full";
      if (weekday(date) === i % 7) return; // weekly off
      ros.push({ userId: u.id, date, shiftId: shift });
      if (d < 0) return;
      const start = cfg.shifts.find((x) => x.id === shift)!.start;
      const lateBy = chance(0.12) ? 12 + Math.floor(rnd() * 25) : Math.floor(rnd() * 8) - 5;
      const inAt = new Date(istInstant(date, start).getTime() + lateBy * 60_000);
      if (d === 0 && inAt > now) return; // today: only shifts that have started, still clocked in
      att.push({ userId: u.id, outletId: u.outlet, date, clockIn: inAt, clockOut: d === 0 ? null : new Date(inAt.getTime() + (7.5 + rnd() * 2) * 3600_000), lateMin: lateBy > cfg.ops.lateGraceMin ? lateBy : 0 });
    });
  }
  await bulk(db, s.roster, ros, 400);
  await bulk(db, s.attendance, att, 400);

  // ---------- Reservations, waitlist, reviews ----------
  const resv: Ins<typeof s.reservations>[] = [];
  const swnT = tablesByOutlet.get(swn.id)!;
  const booking = (at: Date, outletId: string, tableId: string | null, status: "booked" | "seated" | "no_show") => {
    const c = pickCustomer();
    resv.push({ outletId, customerId: c.id, name: c.name, phone: c.phone, partySize: 2 + Math.floor(rnd() * 5), at, tableId, status, notes: pick(["", "", "Birthday celebration", "Window table please", "Kids chair needed", "Anniversary"]), source: pick(["phone", "walk-in", "whatsapp"]) });
  };
  const pastStatus = () => (chance(0.85) ? ("seated" as const) : ("no_show" as const));
  for (let d = -10; d < 0; d++) for (let k = 0; k < 2; k++) booking(istInstant(addDays(today, d), pick(["13:00", "13:30", "20:00", "20:30", "21:00"])), chance(0.75) ? swn.id : kkd.id, null, pastStatus());
  // Lunch today (over), tonight (from 45 minutes after `now`), tomorrow and the day after.
  booking(new Date(lunchEnd - 120 * MIN), swn.id, null, "seated");
  // Relative to now, but never at 4 am: a run at night or early morning books the coming evening.
  const tonight = (afterMin: number, evening: string) => {
    const at = new Date(Math.ceil((now.getTime() + afterMin * MIN) / (15 * MIN)) * 15 * MIN);
    return istHour(at) >= 12 ? at : istInstant(istDate(at), evening);
  };
  booking(tonight(45, "19:30"), swn.id, swnT[9].id, "booked");
  booking(tonight(90, "20:15"), swn.id, swnT[11].id, "booked");
  booking(tonight(120, "21:00"), kkd.id, null, "booked");
  for (const d of [1, 2]) {
    for (const [time, table] of [["13:00", 4], ["20:00", 5], ["20:30", 9]] as const) booking(istInstant(addDays(today, d), time), swn.id, swnT[table].id, "booked");
  }
  await bulk(db, s.reservations, resv, 200);
  if (live) {
    await db.insert(s.waitlist).values([
      { outletId: swn.id, name: "Manish Demowala", phone: "5000150001", partySize: 4, quotedMin: 15, createdAt: new Date(now.getTime() - 6 * 60_000) },
      { outletId: swn.id, name: "Sakshi Testwala", phone: "5000150002", partySize: 2, quotedMin: 10, status: "notified", createdAt: new Date(now.getTime() - 14 * 60_000) },
    ]);
  }
  const REVIEWS: [number, string][] = [
    [5, "Paneer butter masala was amazing and the kulhad chai is a must try. Staff very polite."],
    [4, "Food was tasty, dal makhani was rich. Service was a bit slow on Sunday night."],
    [2, "Order came cold and late. Naan was chewy. Expected better from this place."],
    [5, "Best chilli paneer in Swaroop Nagar! Quick delivery and good packaging."],
    [3, "Taste theek tha but quantity kam thi for the price. Biryani was average."],
    [1, "Waited 40 minutes for our food and the waiter was rude. Very disappointed."],
    [4, "Masala dosa was crisp and sambar was hot. Clean place, good for family."],
    [5, "Mast khana! Butter chicken ekdum zabardast. Will come again."],
    [2, "Found the restaurant noisy and the table was not clean. Food was okay."],
    [4, "Good value thali, fresh rotis. Parking is a problem though."],
    [3, "Delivery took 55 minutes, food was lukewarm. Packaging was good though."],
    [5, "Ordered for a party of 12, everything was on time and delicious. Thank you!"],
    [1, "Bill had items we never ordered. Manager fixed it but very unprofessional."],
    [4, "Hakka noodles and manchurian were spot on. Prices are reasonable."],
    [2, "Too oily food, felt heavy after eating. Gulab jamun was nice though."],
    [5, "Lovely ambience upstairs, cold coffee and brownie were great."],
  ];
  await db.insert(s.reviews).values(
    REVIEWS.map(([rating, text], i) => ({ outletId: i % 3 === 0 ? kkd.id : swn.id, platform: pick(["Google", "Zomato", "Swiggy"]), rating, author: `${pick(FIRST)} (demo)`, text, at: new Date(now.getTime() - (i * 2 + 1) * 86400_000), ...(i > 11 ? { reply: "Thank you for your feedback! (DEMO reply)", repliedAt: new Date(now.getTime() - i * 86400_000) } : {}) })),
  );

  // ---------- Live QR order + table request ----------
  if (live) {
    const t4 = swnT[3];
    const qrItems = [
      { itemId: byCode.get("BV01")!.id, qty: 2, notes: "" },
      { itemId: byCode.get("CS07")!.id, variantId: byCode.get("CS07")!.variants[0].id, qty: 1, notes: "Extra chutney" },
    ];
    await db.insert(s.qrOrders).values({ outletId: swn.id, tableId: t4.id, items: qrItems, guestName: "Guest at T4", createdAt: new Date(now.getTime() - 2 * 60_000) });
    await db.insert(s.tableRequests).values({ outletId: swn.id, tableId: swnT[1].id, kind: "water", createdAt: new Date(now.getTime() - 60_000) });
  }

  // ---------- Counters (so new numbers continue the series) ----------
  if (counters.size) await db.insert(s.counters).values([...counters].map(([key, value]) => ({ key, value }))).onConflictDoNothing();
  await db.insert(s.auditLog).values({ userName: "system", action: "seed.demo", details: { days: DAYS, orders: orders.length, bills: billRows.length } });
  return { skipped: false, bills: billRows.length };
}
