"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { floors, outlets, stations, tables } from "@/db/schema";
import { formObject, run, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requirePerm } from "@/lib/auth";
import { parseRupees } from "@/lib/money";
import { clearSettingsCache, DEFAULT_SETTINGS, getSetting, saveSetting, type SettingKey } from "@/lib/settings";
import { FIELD_META } from "@/lib/settings-meta";
import { isUniqueViolation } from "@/server/common";
import { invalidateCatalog } from "@/server/views";

const OPS_KEYS: SettingKey[] = ["ops", "reasons", "shifts", "templates"];

/** Generic settings save: coerces each field by its default's type and the field meta (₹, %, lines). */
export async function saveSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const f = formObject(fd);
    const key = f.__key as SettingKey;
    if (!(key in DEFAULT_SETTINGS)) throw new UserError("Unknown settings section.");
    const u = await requirePerm(OPS_KEYS.includes(key) ? "settings.ops" : "settings.manage");
    const db = await getDb();
    const cur = (await getSetting(db, key)) as Record<string, unknown>;
    let next: unknown;
    if (key === "taxGroups") {
      const groups: { id: string; name: string; components: { label: string; rateBp: number }[] }[] = [];
      for (let i = 0; i < 12; i++) {
        const id = (f[`g${i}_id`] ?? "").trim();
        if (!id) continue;
        const comps: { label: string; rateBp: number }[] = [];
        for (let k = 0; k < 3; k++) {
          const label = (f[`g${i}_c${k}_label`] ?? "").trim();
          const rate = Number(f[`g${i}_c${k}_rate`] ?? "");
          if (label && Number.isFinite(rate)) comps.push({ label, rateBp: Math.round(rate * 100) });
        }
        groups.push({ id: id.toLowerCase(), name: (f[`g${i}_name`] ?? id).trim(), components: comps });
      }
      next = groups;
    } else if (key === "shifts") {
      const out: { id: string; name: string; start: string; end: string }[] = [];
      for (let i = 0; i < 8; i++) if (f[`s${i}_id`]?.trim()) out.push({ id: f[`s${i}_id`].trim().toLowerCase(), name: f[`s${i}_name`].trim(), start: f[`s${i}_start`], end: f[`s${i}_end`] });
      next = out;
    } else if (key === "aggregators") {
      next = { swiggy: { enabled: f.swiggy_enabled === "on", commissionPct: Number(f.swiggy_commissionPct) }, zomato: { enabled: f.zomato_enabled === "on", commissionPct: Number(f.zomato_commissionPct) } };
    } else {
      const obj: Record<string, unknown> = { ...cur };
      for (const [field, def] of Object.entries(DEFAULT_SETTINGS[key] as Record<string, unknown>)) {
        const meta = FIELD_META[`${key}.${field}`];
        const raw = f[field];
        if (typeof def === "boolean") obj[field] = raw === "on";
        else if (raw === undefined) continue;
        else if (Array.isArray(def)) obj[field] = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        else if (meta?.kind === "rupees") {
          const p = parseRupees(raw);
          if (p == null) throw new UserError(`${meta.label}: enter an amount in rupees.`);
          obj[field] = p;
        } else if (meta?.kind === "pct") obj[field] = Math.round(Number(raw) * 100);
        else if (typeof def === "number") obj[field] = Number(raw);
        else obj[field] = raw;
      }
      next = obj;
    }
    await saveSetting(db, key, next as never);
    clearSettingsCache();
    await audit(db, { userId: u.id, userName: u.name, action: "settings.update", entity: "settings", entityId: key });
    revalidatePath("/", "layout");
    return { ok: true, message: "Settings saved" };
  });
}

const OutletInput = z.object({
  name: z.string().trim().min(2).max(60),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,6}$/, "2-6 letters/digits"),
  billPrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,5}$/, "1-5 letters/digits (bill numbers must stay ≤ 16 characters)"),
  address: z.string().trim().max(300).default(""),
  phone: z.string().trim().max(15).default(""),
  gstin: z.string().trim().toUpperCase().refine((v) => !v || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v), "GSTIN should be 15 characters, e.g. 09ABCDE1234F1Z5").default(""),
  fssai: z.string().trim().refine((v) => !v || /^\d{14}$/.test(v), "FSSAI number is 14 digits").default(""),
  fssaiExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().or(z.literal("").transform(() => null)),
  stateCode: z.string().trim().regex(/^\d{2}$/).default("09"),
  upiId: z.string().trim().max(80).default(""),
});

export async function outletAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("settings.manage");
    const db = await getDb();
    const f = formObject(fd);
    const p = OutletInput.parse(f);
    try {
      if (f.id) await db.update(outlets).set({ ...p, fssaiExpiry: p.fssaiExpiry ?? null, active: f.active === "on" }).where(eq(outlets.id, z.uuid().parse(f.id)));
      else {
        const [o] = await db.insert(outlets).values({ ...p, fssaiExpiry: p.fssaiExpiry ?? null }).returning();
        await db.insert(stations).values({ outletId: o.id, code: "KITCHEN", name: "Kitchen", isDefault: true });
        const [fl] = await db.insert(floors).values({ outletId: o.id, name: "Main hall" }).returning();
        await db.insert(tables).values(Array.from({ length: 4 }, (_, i) => ({ outletId: o.id, floorId: fl.id, name: `T${i + 1}`, seats: 4, sort: i })));
      }
    } catch (e) {
      if (isUniqueViolation(e)) throw new UserError("Another outlet already uses that code.");
      throw e;
    }
    await audit(db, { userId: u.id, userName: u.name, action: f.id ? "outlet.update" : "outlet.create", details: { code: p.code } });
    revalidatePath("/settings");
    return { ok: true, message: "Outlet saved" };
  });
}

export async function floorAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("settings.ops");
    const db = await getDb();
    const f = formObject(fd);
    const name = z.string().trim().min(2).max(40).parse(f.name);
    if (f.id) await db.update(floors).set({ name }).where(eq(floors.id, z.uuid().parse(f.id)));
    else await db.insert(floors).values({ outletId: z.uuid().parse(f.outletId), name, sort: 99 });
    await audit(db, { userId: u.id, userName: u.name, action: "floor.save", details: { name } });
    revalidatePath("/settings");
    return { ok: true, message: "Floor saved" };
  });
}

export async function tableAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("settings.ops");
    const db = await getDb();
    const f = formObject(fd);
    const p = z.object({ name: z.string().trim().min(1).max(10), seats: z.coerce.number().int().min(1).max(40), sort: z.coerce.number().int().min(0).max(999).default(0) }).parse(f);
    try {
      if (f.id) await db.update(tables).set({ ...p, active: f.active === "on" }).where(eq(tables.id, z.uuid().parse(f.id)));
      else {
        const floorId = z.uuid().parse(f.floorId);
        const [fl] = await db.select().from(floors).where(eq(floors.id, floorId)).limit(1);
        if (!fl) throw new UserError("Floor not found.");
        await db.insert(tables).values({ ...p, floorId, outletId: fl.outletId });
      }
    } catch (e) {
      if (isUniqueViolation(e)) throw new UserError("A table with that name already exists in this outlet.");
      throw e;
    }
    await audit(db, { userId: u.id, userName: u.name, action: "table.save", details: { name: p.name, seats: p.seats } });
    revalidatePath("/settings");
    return { ok: true, message: "Table saved" };
  });
}

export async function stationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("settings.ops");
    const db = await getDb();
    const f = formObject(fd);
    const p = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,20}$/), name: z.string().trim().min(2).max(40), printerName: z.string().trim().max(60).default(""), paperWidth: z.coerce.number().refine((v) => v === 58 || v === 80, "58 or 80 mm"), copies: z.coerce.number().int().min(1).max(3) }).parse(f);
    const outletId = z.uuid().parse(f.outletId);
    if (f.isDefault === "on") await db.update(stations).set({ isDefault: false }).where(eq(stations.outletId, outletId));
    try {
      if (f.id) await db.update(stations).set({ ...p, isDefault: f.isDefault === "on", active: f.active === "on" }).where(and(eq(stations.id, z.uuid().parse(f.id)), eq(stations.outletId, outletId)));
      else await db.insert(stations).values({ ...p, outletId, isDefault: f.isDefault === "on" });
    } catch (e) {
      if (isUniqueViolation(e)) throw new UserError("That station code already exists in this outlet.");
      throw e;
    }
    invalidateCatalog();
    await audit(db, { userId: u.id, userName: u.name, action: "station.save", details: { code: p.code } });
    revalidatePath("/settings");
    return { ok: true, message: "Station saved" };
  });
}
