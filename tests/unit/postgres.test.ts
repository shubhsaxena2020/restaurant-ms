/**
 * True-parallel races on a REAL Postgres (separate connections). PGlite runs one query at a time,
 * so races only show up here. Runs when TEST_DATABASE_URL is set (CI service container or a local
 * Docker Postgres). The database is wiped, migrated and seeded first.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq, inArray, sql } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { DB } from "@/db";
import { getDb, nextCounter } from "@/db";
import { refreshDemoIfStale } from "@/db/demo-reset";
import { LOCKDOWN_SQL } from "@/db/lockdown";
import { generateBill, nextBillNumber, settleBill } from "@/server/billing";
import { acceptAggregatorOrder, ingestAggregatorOrder } from "@/server/online";
import { addItems, fireKot, openOrder } from "@/server/orders";
import { bizDate } from "@/server/common";
import { fixture, migrationStatements } from "./helpers";

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d("real Postgres concurrency", () => {
  let client: ReturnType<typeof postgres>;
  let f: Awaited<ReturnType<typeof fixture>>;
  beforeAll(async () => {
    client = postgres(url!, { max: 30, prepare: false, onnotice: () => {} });
    await client.unsafe("drop schema if exists public cascade; create schema public; drop schema if exists drizzle cascade;");
    for (const st of migrationStatements()) await client.unsafe(st);
    await client.unsafe(LOCKDOWN_SQL);
    f = await fixture(drizzle(client, { schema }) as unknown as DB);
  }, 180_000);
  afterAll(async () => {
    await client?.end();
  });

  it("RLS is enabled on every table (Supabase Data API cannot read data)", async () => {
    const rows = await client`select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`;
    expect(rows.length).toBeGreaterThan(40);
    expect(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname)).toEqual([]);
  });

  it("40 parallel KOT numbers for one outlet/day are unique and gap-free", async () => {
    const key = `kot:${f.swn.id}:2099-01-01`;
    const nums = await Promise.all(Array.from({ length: 40 }, () => f.db.transaction((tx) => nextCounter(tx, key))));
    expect(new Set(nums).size).toBe(40);
    expect([...nums].sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
  });

  it("40 parallel bill numbers are unique and consecutive", async () => {
    const outlet = { id: crypto.randomUUID(), billPrefix: "RACE" };
    const nums = await Promise.all(Array.from({ length: 40 }, () => f.db.transaction((tx) => nextBillNumber(tx, outlet, "2026-11-30"))));
    expect(new Set(nums).size).toBe(40);
    const seq = nums.map((n) => Number(n.split("/")[2])).sort((a, b) => a - b);
    expect(seq).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    expect(nums[0]).toMatch(/^RACE\/26-27\/\d{5}$/);
  });

  it("10 devices opening the last free table: exactly one order", async () => {
    const [t] = await f.db.select().from(schema.tables).where(and(eq(schema.tables.outletId, f.swn.id), eq(schema.tables.name, "F5")));
    const res = await Promise.allSettled(Array.from({ length: 10 }, () => openOrder(f.db, { outletId: f.swn.id, type: "dine_in", source: "captain", tableId: t.id, guests: 2 }, f.actor)));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of res) if (r.status === "rejected") expect(String(r.reason)).toMatch(/just opened/);
    const running = await f.db.select().from(schema.orders).where(and(eq(schema.orders.tableId, t.id), inArray(schema.orders.status, ["open", "billed"])));
    expect(running).toHaveLength(1);
  });

  it("20 parallel KOTs deduct stock exactly (no lost updates)", async () => {
    const paneer = await f.ing("Paneer");
    const before = await f.stockOf(f.kkd.id, paneer.id);
    const tikka = await f.item("TV01"); // 0.2 kg paneer
    const orders = await Promise.all(Array.from({ length: 20 }, () => openOrder(f.db, { outletId: f.kkd.id, type: "takeaway", source: "pos" }, f.actor)));
    for (const o of orders) await addItems(f.db, { orderId: o.id, lines: [{ itemId: tikka.id, addonIds: [], qty: 1, notes: "" }] }, f.actor);
    await Promise.all(orders.map((o) => fireKot(f.db, { orderId: o.id }, f.actor)));
    expect(await f.stockOf(f.kkd.id, paneer.id)).toBeCloseTo(before - 20 * 0.2, 3);
    const date = await bizDate(f.db);
    const kots = await f.db.select().from(schema.kots).where(and(eq(schema.kots.outletId, f.kkd.id), eq(schema.kots.businessDate, date)));
    expect(new Set(kots.map((k) => k.number)).size).toBe(kots.length);
  });

  it("two devices sending the same order's KOT at once send the items only once", async () => {
    const o = await openOrder(f.db, { outletId: f.swn.id, type: "takeaway", source: "pos" }, f.actor);
    const naan = await f.item("BR04");
    await addItems(f.db, { orderId: o.id, lines: [{ itemId: naan.id, addonIds: [], qty: 3, notes: "" }] }, f.actor);
    const res = await Promise.all(Array.from({ length: 6 }, () => fireKot(f.db, { orderId: o.id }, f.actor)));
    expect(res.flat()).toHaveLength(1);
  });

  it("parallel settlements of one bill: exactly one succeeds", async () => {
    const o = await openOrder(f.db, { outletId: f.swn.id, type: "takeaway", source: "pos" }, f.actor);
    const thali = await f.item("TH01");
    await addItems(f.db, { orderId: o.id, lines: [{ itemId: thali.id, addonIds: [], qty: 1, notes: "" }] }, f.actor);
    await fireKot(f.db, { orderId: o.id }, f.actor);
    const [b] = await generateBill(f.db, { orderId: o.id }, f.actor);
    const res = await Promise.allSettled(Array.from({ length: 8 }, () => settleBill(f.db, { billId: b.id, tenders: [{ mode: "cash", amount: b.total }] }, f.actor)));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const pays = await f.db.select().from(schema.payments).where(eq(schema.payments.billId, b.id));
    expect(pays.reduce((s, p) => s + p.amount, 0)).toBe(b.total);
  });

  it("duplicate webhook deliveries and double-accepts create one order", async () => {
    const payload = { platform: "zomato" as const, externalId: "ZORACE1", outletCode: "SWN", customerName: "", instructions: "", prepMinutes: 20, items: [{ code: "BV01", name: "Kulhad Chai", qty: 2, price: 3900 }] };
    const ingests = await Promise.all(Array.from({ length: 8 }, () => ingestAggregatorOrder(f.db, payload)));
    expect(new Set(ingests.map((i) => i.order.id)).size).toBe(1);
    const res = await Promise.allSettled(Array.from({ length: 5 }, () => acceptAggregatorOrder(f.db, { id: ingests[0].order.id }, f.actor)));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const orders = await f.db.select().from(schema.orders).where(eq(schema.orders.source, "zomato"));
    expect(orders.filter((o) => o.notes.includes("ZORACE1"))).toHaveLength(1);
  });

  it("a second request during the sign-in demo refresh does not close the database connection under it", async () => {
    vi.stubEnv("DATABASE_URL", url!);
    vi.stubEnv("SHOW_DEMO_BANNER", "1");
    vi.stubEnv("DEMO_AUTO_REFRESH", "1");
    await client`update audit_log set at = now() - interval '3 hours'`;
    const db = await getDb();
    const errors = vi.spyOn(console, "error");
    // Hold the reset lock from outside, so the refresh runs longer than the pool's 5 s idle limit.
    const other = await client.reserve();
    await other`select pg_advisory_lock(hashtext('rms-demo-reset'))`;
    const refresh = refreshDemoIfStale(db);
    await new Promise((r) => setTimeout(r, 6_500));
    await (await getDb()).execute(sql`select 1`);
    await other`insert into audit_log (user_name, action) values ('x', 'order.cancel')`; // now somebody is busy: nothing to rebuild
    await other`select pg_advisory_unlock(hashtext('rms-demo-reset'))`;
    other.release();
    expect(await refresh).toBe(false);
    await db.execute(sql`select 1`); // the sign-in goes on with the same connection
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    vi.unstubAllEnvs();
    await (globalThis as unknown as { __rmsPg: { client: ReturnType<typeof postgres> } }).__rmsPg.client.end();
  });
});
