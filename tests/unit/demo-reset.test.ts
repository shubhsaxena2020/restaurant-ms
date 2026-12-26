import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import { demoIsStale, resetDemo } from "@/db/demo-reset";
import { istInstant } from "@/lib/time";
import { createTestDb, fixture } from "./helpers";

const NOW = istInstant("2027-01-09", "20:00");

describe("demo reset", () => {
  it("refuses an empty or real database", async () => {
    await expect(resetDemo(await createTestDb(), { apply: true, days: 1 })).rejects.toThrow(/not the demo/);
    const f = await fixture();
    await f.db.update(s.outlets).set({ gstin: "09ABCDE1234F1Z5" }).where(eq(s.outlets.code, "SWN"));
    await expect(resetDemo(f.db, { apply: true, days: 1 })).rejects.toThrow(/GSTIN/);
  });

  it("dry run changes nothing; apply keeps logins and table ids and dates everything around now", async () => {
    const f = await fixture(undefined, { days: 1, live: true });
    const users = await f.db.select().from(s.users);
    const tables = (await f.db.select().from(s.tables)).map((t) => t.id).sort();
    const orderIds = async () => (await f.db.select({ id: s.orders.id }).from(s.orders)).map((o) => o.id).sort();
    const before = await orderIds();

    const plan = await resetDemo(f.db, { apply: false, days: 2, now: NOW });
    expect(plan!.find((p) => p.table === "orders")!.delete).toBe(before.length);
    expect(await orderIds()).toEqual(before);

    await resetDemo(f.db, { apply: true, days: 2, now: NOW });
    expect(await f.db.select().from(s.users)).toEqual(users);
    expect((await f.db.select().from(s.tables)).map((t) => t.id).sort()).toEqual(tables);

    const ago = (d: Date) => Math.round((NOW.getTime() - d.getTime()) / 60_000);
    const orders = await f.db.select().from(s.orders);
    const running = orders.filter((o) => o.status === "open" || o.status === "billed");
    expect(running.length).toBeGreaterThan(5);
    for (const o of running) expect(ago(o.createdAt)).toBeGreaterThanOrEqual(10);
    for (const o of running) expect(ago(o.createdAt)).toBeLessThanOrEqual(70);
    const payments = (await f.db.select().from(s.payments)).filter((p) => p.businessDate === "2027-01-09");
    expect(new Set(payments.map((p) => p.mode))).toEqual(new Set(["cash", "upi", "card", "online"]));
    for (const p of payments) expect(ago(p.at)).toBeGreaterThanOrEqual(0);
    const booked = (await f.db.select().from(s.reservations)).filter((r) => r.status === "booked");
    expect(booked.length).toBeGreaterThanOrEqual(8);
    for (const r of booked) expect(ago(r.at)).toBeLessThan(0);
    expect((await f.db.select().from(s.stock)).every((x) => Number(x.qty) >= 0)).toBe(true);
    for (const c of await f.db.select().from(s.customers)) expect(c.phone).toMatch(/^5000/);
    expect(new Set((await f.db.select().from(s.kots)).map((k) => k.status))).toEqual(new Set(["new", "preparing", "ready", "served"]));
  });

  it("still works after a visitor changed a demo user's email", async () => {
    const f = await fixture();
    await f.db.update(s.users).set({ email: "changed@kesar.demo" }).where(eq(s.users.id, f.captain.id));
    await resetDemo(f.db, { apply: true, days: 1 });
    const [kept] = await f.db.select().from(s.users).where(eq(s.users.id, f.captain.id));
    expect(kept.email).toBe("changed@kesar.demo");
  });

  it("is stale after two hours, but not while somebody is using it", async () => {
    const f = await fixture();
    expect(await demoIsStale(f.db)).toBe(false);
    // The next business day starts with empty screens, so it counts as stale at once.
    expect(await demoIsStale(f.db, new Date(Date.now() + 25 * 3_600_000))).toBe(true);
    const later = new Date(Date.now() + 3 * 3_600_000);
    expect(await demoIsStale(f.db, later)).toBe(true);
    await f.db.insert(s.auditLog).values({ userName: "x", action: "order.open", at: new Date(later.getTime() - 60_000) });
    expect(await demoIsStale(f.db, later)).toBe(false);
  });
});
