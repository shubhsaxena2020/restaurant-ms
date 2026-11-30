import { sql, type SQL } from "drizzle-orm";
import type { DB } from "@/db";
import { rowsOf } from "@/db";

/** Date range of business dates (inclusive) and optional outlet scope. */
export type Scope = { from: string; to: string; outletId: string | null };

const outletCond = (alias: string, outletId: string | null): SQL => (outletId ? sql.raw(`${alias}.outlet_id = '${outletId.replace(/[^0-9a-f-]/g, "")}'`) : sql.raw("true"));
const range = (alias: string, s: Scope) => sql`${sql.raw(alias)}.business_date between ${s.from} and ${s.to} and ${outletCond(alias, s.outletId)}`;

async function q<T>(db: DB, query: SQL): Promise<T[]> {
  return rowsOf<T>(await db.execute(query));
}
const n = (v: unknown) => Number(v ?? 0);

export async function salesSummary(db: DB, s: Scope) {
  const [r] = await q<Record<string, unknown>>(
    db,
    sql`select count(*) as bills, coalesce(sum(b.subtotal),0) as gross, coalesce(sum(b.discount + b.loyalty_value),0) as discounts,
        coalesce(sum(b.tax_total + b.service_tax),0) as tax, coalesce(sum(b.service_charge),0) as sc, coalesce(sum(b.total),0) as net,
        coalesce(sum(b.subtotal - b.discount - b.loyalty_value),0) as food_net
        from bills b where b.status = 'settled' and ${range("b", s)}`,
  );
  const [c] = await q<Record<string, unknown>>(db, sql`select coalesce(sum(o.guests),0) as covers, count(*) as orders from orders o where o.status = 'settled' and o.type = 'dine_in' and ${range("o", s)}`);
  const bills = n(r?.bills);
  const covers = n(c?.covers);
  return { bills, gross: n(r?.gross), discounts: n(r?.discounts), tax: n(r?.tax), serviceCharge: n(r?.sc), net: n(r?.net), foodNet: n(r?.food_net), covers, dineInOrders: n(c?.orders), avgBill: bills ? Math.round(n(r?.net) / bills) : 0, perCover: covers ? Math.round(n(r?.food_net) / covers) : 0 };
}

export async function salesByDay(db: DB, s: Scope) {
  const rows = await q<{ d: string; net: string; bills: string }>(db, sql`select b.business_date::text as d, sum(b.total) as net, count(*) as bills from bills b where b.status = 'settled' and ${range("b", s)} group by 1 order by 1`);
  return rows.map((r) => ({ date: r.d, net: n(r.net), bills: n(r.bills) }));
}

/** Average orders per weekday × hour (IST) over the range: grid[weekday][hour]. */
export async function hourHeatmap(db: DB, s: Scope) {
  const rows = await q<{ dow: number; h: number; cnt: string; days: string }>(
    db,
    sql`with x as (select o.business_date, extract(dow from o.business_date)::int as dow, extract(hour from o.created_at at time zone 'Asia/Kolkata')::int as h from orders o where o.status = 'settled' and ${range("o", s)})
        select dow, h, count(*) as cnt, (select count(distinct business_date) from x x2 where x2.dow = x.dow) as days from x group by dow, h`,
  );
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const r of rows) grid[r.dow][r.h] = n(r.cnt) / Math.max(1, n(r.days));
  return grid;
}

export async function salesByHour(db: DB, s: Scope) {
  const rows = await q<{ h: number; net: string; orders: string }>(db, sql`select extract(hour from b.created_at at time zone 'Asia/Kolkata')::int as h, sum(b.total) as net, count(*) as orders from bills b where b.status = 'settled' and ${range("b", s)} group by 1 order by 1`);
  return rows.map((r) => ({ hour: r.h, net: n(r.net), orders: n(r.orders) }));
}

export async function byMode(db: DB, s: Scope) {
  const rows = await q<{ mode: string; kind: string; amt: string }>(db, sql`select p.mode, p.kind, sum(p.amount) as amt from payments p where ${range("p", s)} group by 1, 2`);
  const out: Record<string, number> = {};
  for (const r of rows) out[r.mode] = (out[r.mode] ?? 0) + (r.kind === "refund" ? -n(r.amt) : n(r.amt));
  return out;
}

export async function byChannel(db: DB, s: Scope) {
  const rows = await q<{ type: string; source: string; net: string; orders: string }>(db, sql`select o.type, o.source, sum(b.total) as net, count(distinct o.id) as orders from bills b join orders o on o.id = b.order_id where b.status = 'settled' and ${range("b", s)} group by 1, 2 order by 3 desc`);
  return rows.map((r) => ({ type: r.type, source: r.source, net: n(r.net), orders: n(r.orders) }));
}

/** Recipe cost per item (Full portion) at current ingredient costs, paise. */
export async function itemCosts(db: DB): Promise<Map<string, number>> {
  const rows = await q<{ item_id: string; cost: string }>(db, sql`select r.item_id, sum(r.qty * i.cost_per_unit) as cost from recipe_lines r join ingredients i on i.id = r.ingredient_id where r.item_id is not null group by 1`);
  return new Map(rows.map((r) => [r.item_id, Math.round(n(r.cost))]));
}

export type ItemSales = { itemId: string; name: string; category: string; qty: number; revenue: number; cost: number; price: number };

/** Sold items (not cancelled, excluding complimentary revenue) with theoretical food cost. */
export async function itemSales(db: DB, s: Scope): Promise<ItemSales[]> {
  const rows = await q<{ item_id: string; name: string; category: string; qty: string; revenue: string; cost: string; price: string }>(
    db,
    sql`select oi.item_id, mi.name, mc.name as category, sum(oi.qty) as qty,
          sum(case when oi.complimentary then 0 else (oi.unit_price + oi.addon_total) * oi.qty end) as revenue,
          sum(oi.qty * coalesce(iv.recipe_factor, 1) * coalesce(rc.cost, 0)) as cost, max(mi.price) as price
        from order_items oi join orders o on o.id = oi.order_id join menu_items mi on mi.id = oi.item_id join menu_categories mc on mc.id = mi.category_id
        left join item_variants iv on iv.id = oi.variant_id
        left join (select r.item_id, sum(r.qty * i.cost_per_unit) as cost from recipe_lines r join ingredients i on i.id = r.ingredient_id where r.item_id is not null group by 1) rc on rc.item_id = oi.item_id
        where o.status = 'settled' and oi.status <> 'cancelled' and ${range("o", s)}
        group by 1, 2, 3 order by revenue desc`,
  );
  return rows.map((r) => ({ itemId: r.item_id, name: r.name, category: r.category, qty: n(r.qty), revenue: n(r.revenue), cost: Math.round(n(r.cost)), price: n(r.price) }));
}

export async function byCategory(db: DB, s: Scope, preloaded?: ItemSales[]) {
  const items = preloaded ?? (await itemSales(db, s));
  const m = new Map<string, { category: string; qty: number; revenue: number; cost: number }>();
  for (const i of items) {
    const c = m.get(i.category) ?? { category: i.category, qty: 0, revenue: 0, cost: 0 };
    c.qty += i.qty;
    c.revenue += i.revenue;
    c.cost += i.cost;
    m.set(i.category, c);
  }
  return [...m.values()].sort((a, b) => b.revenue - a.revenue);
}

export async function wastage(db: DB, s: Scope) {
  const rows = await q<{ reason: string; name: string; unit: string; qty: string; value: string }>(
    db,
    sql`select sm.reason, i.name, i.unit, -sum(sm.qty) as qty, -sum(sm.qty * coalesce(nullif(sm.unit_cost, 0), i.cost_per_unit)) as value
        from stock_moves sm join ingredients i on i.id = sm.ingredient_id where sm.kind = 'wastage' and ${range("sm", s)} group by 1, 2, 3 order by 5 desc`,
  );
  return rows.map((r) => ({ reason: r.reason, name: r.name, unit: r.unit, qty: n(r.qty), value: Math.round(n(r.value)) }));
}

/** Actual consumption value (sales + wastage + count adjustments) for the actual-vs-theoretical food cost. */
export async function consumptionValue(db: DB, s: Scope) {
  const rows = await q<{ kind: string; value: string }>(db, sql`select sm.kind, -sum(sm.qty * i.cost_per_unit) as value from stock_moves sm join ingredients i on i.id = sm.ingredient_id where sm.kind in ('sale','reversal','wastage','count') and ${range("sm", s)} group by 1`);
  return Object.fromEntries(rows.map((r) => [r.kind, Math.round(n(r.value))])) as Record<string, number>;
}

export async function staffPerformance(db: DB, s: Scope) {
  const rows = await q<{ name: string; role: string; orders: string; sales: string; covers: string; cancels: string; cancel_value: string }>(
    db,
    sql`select u.name, u.role, count(distinct o.id) as orders,
          coalesce(sum((select sum(b.total) from bills b where b.order_id = o.id and b.status = 'settled')),0) as sales,
          coalesce(sum(o.guests),0) as covers,
          coalesce(sum((select count(*) from order_items oi where oi.order_id = o.id and oi.cancelled_after_kot)),0) as cancels,
          coalesce(sum((select sum((oi.unit_price + oi.addon_total) * oi.qty) from order_items oi where oi.order_id = o.id and oi.cancelled_after_kot)),0) as cancel_value
        from orders o join users u on u.id = o.captain_id where o.status = 'settled' and ${range("o", s)} group by 1, 2 order by sales desc`,
  );
  return rows.map((r) => ({ name: r.name, role: r.role, orders: n(r.orders), sales: n(r.sales), covers: n(r.covers), cancels: n(r.cancels), cancelValue: n(r.cancel_value) }));
}

export async function gstSummary(db: DB, s: Scope) {
  const rows = await q<{ tax_mode: string; bills: string; taxable: string; total: string; taxes: unknown }>(
    db,
    sql`select b.tax_mode, count(*) as bills, sum(b.taxable + b.service_charge) as taxable, sum(b.total) as total, jsonb_agg(b.taxes) as taxes from bills b where b.status = 'settled' and ${range("b", s)} group by 1`,
  );
  return rows.map((r) => {
    const comps = new Map<string, number>();
    for (const list of (r.taxes as { label: string; rateBp: number; amount: number }[][]) ?? []) for (const t of list ?? []) comps.set(`${t.label} @ ${(t.rateBp / 100).toFixed(2)}%`, (comps.get(`${t.label} @ ${(t.rateBp / 100).toFixed(2)}%`) ?? 0) + t.amount);
    return { mode: r.tax_mode, bills: n(r.bills), taxable: n(r.taxable), total: n(r.total), components: [...comps].map(([label, amount]) => ({ label, amount })) };
  });
}

export async function aggregatorRecon(db: DB, s: Scope) {
  const rows = await q<{ platform: string; status: string; orders: string; items: string; fee: string; billed: string }>(
    db,
    sql`select a.platform, a.status, count(*) as orders, sum(a.item_total) as items, sum(a.platform_fee) as fee,
          coalesce(sum((select sum(b.total) from bills b where b.order_id = a.order_id and b.status = 'settled')),0) as billed
        from aggregator_orders a where (a.received_at at time zone 'Asia/Kolkata')::date between ${s.from} and ${s.to} and ${outletCond("a", s.outletId)} group by 1, 2 order by 1, 2`,
  );
  return rows.map((r) => ({ platform: r.platform, status: r.status, orders: n(r.orders), items: n(r.items), fee: n(r.fee), billed: n(r.billed) }));
}

export async function leakage(db: DB, s: Scope) {
  const [voids, discounts, ncs, reopen] = await Promise.all([
    q<Record<string, unknown>>(db, sql`select b.number, b.total, b.void_reason, u.name as by from bills b left join users u on u.id = b.voided_by where b.status = 'void' and ${range("b", s)} order by b.created_at desc limit 50`),
    q<Record<string, unknown>>(db, sql`select b.number, b.subtotal, b.discount, b.discount_reason, u.name as by from bills b left join users u on u.id = b.discount_by where b.discount > 0 and b.status = 'settled' and ${range("b", s)} order by b.discount desc limit 50`),
    q<Record<string, unknown>>(db, sql`select oi.name, oi.qty, (oi.unit_price + oi.addon_total) * oi.qty as value, oi.nc_reason, o.number from order_items oi join orders o on o.id = oi.order_id where oi.complimentary and oi.status <> 'cancelled' and ${range("o", s)} order by o.created_at desc limit 50`),
    q<Record<string, unknown>>(db, sql`select b.number, b.modified_count, b.printed_count, b.total from bills b where (b.modified_count > 0 or b.printed_count > 1) and ${range("b", s)} order by b.modified_count desc, b.printed_count desc limit 50`),
  ]);
  return { voids, discounts, ncs, reopen };
}

/** Bill-wise sales register (for the CA: GSTR-1 / Tally import). Void bills are listed with zero values. */
export async function salesRegister(db: DB, s: Scope) {
  const rows = await q<Record<string, unknown>>(
    db,
    sql`select b.business_date::text as date, b.number, o.name as outlet, ord.type, ord.source, b.customer_gstin, b.status, b.tax_mode,
          b.subtotal, b.discount + b.loyalty_value as discount, b.packing + b.delivery as charges, b.taxable, b.taxes, b.service_charge, b.service_tax, b.round_off, b.total,
          coalesce((select string_agg(p.mode || ':' || (p.amount / 100.0)::text, ' ') from payments p where p.bill_id = b.id and p.kind = 'payment'), '') as modes
        from bills b join outlets o on o.id = b.outlet_id join orders ord on ord.id = b.order_id
        where ${range("b", s)} order by b.business_date, b.number`,
  );
  return rows.map((r) => {
    const taxes = (r.taxes as { label: string; rateBp: number; amount: number }[]) ?? [];
    const comp = (l: string) => taxes.filter((t) => t.label === l).reduce((a, t) => a + t.amount, 0);
    const v = r.status === "void";
    return { date: String(r.date), number: String(r.number), outlet: String(r.outlet), type: String(r.type), source: String(r.source), gstin: String(r.customer_gstin ?? ""), status: String(r.status), taxMode: String(r.tax_mode), subtotal: v ? 0 : n(r.subtotal), discount: v ? 0 : n(r.discount), charges: v ? 0 : n(r.charges), taxable: v ? 0 : n(r.taxable) + n(r.service_charge), cgst: v ? 0 : comp("CGST") + comp("CGST on service charge"), sgst: v ? 0 : comp("SGST") + comp("SGST on service charge"), roundOff: v ? 0 : n(r.round_off), total: v ? 0 : n(r.total), modes: String(r.modes) };
  });
}

/** Theoretical recipe consumption per ingredient per day (for forecasting reorder needs). */
export async function dailyItemQty(db: DB, outletId: string | null, from: string, to: string) {
  const rows = await q<{ d: string; item_id: string; qty: string }>(
    db,
    sql`select o.business_date::text as d, oi.item_id, sum(oi.qty * coalesce(iv.recipe_factor, 1)) as qty from order_items oi join orders o on o.id = oi.order_id left join item_variants iv on iv.id = oi.variant_id
        where o.status in ('settled','open','billed') and oi.status <> 'cancelled' and o.business_date between ${from} and ${to} and ${outletCond("o", outletId)} group by 1, 2`,
  );
  return rows.map((r) => ({ date: r.d, itemId: r.item_id, qty: n(r.qty) }));
}

/** Per-staff leakage signals for the anomaly detector. */
export async function staffSignals(db: DB, s: Scope) {
  const rows = await q<Record<string, unknown>>(
    db,
    sql`with sales as (
          select coalesce(o.captain_id, o.created_by) as uid, count(distinct o.id) as orders,
                 sum((oi.unit_price + oi.addon_total) * oi.qty) filter (where oi.status <> 'cancelled' or oi.cancelled_after_kot) as punched,
                 sum((oi.unit_price + oi.addon_total) * oi.qty) filter (where oi.cancelled_after_kot) as cancel_value,
                 count(*) filter (where oi.cancelled_after_kot) as cancels,
                 sum((oi.unit_price + oi.addon_total) * oi.qty) filter (where oi.complimentary and oi.status <> 'cancelled') as nc_value
          from orders o join order_items oi on oi.order_id = o.id where o.status <> 'merged' and ${range("o", s)} group by 1),
        disc as (select b.discount_by as uid, count(*) as disc_bills, sum(b.discount) as disc_value from bills b where b.discount > 0 and b.status <> 'void' and ${range("b", s)} group by 1),
        billed as (select b.created_by as uid, count(*) as bills, sum(b.subtotal) as billed_value, sum(b.modified_count) as reopens, sum(greatest(b.printed_count - 1, 0)) as reprints, count(*) filter (where b.status = 'void') as voids from bills b where ${range("b", s)} group by 1)
        select u.id, u.name, u.role, coalesce(s.orders,0) as orders, coalesce(s.punched,0) as punched, coalesce(s.cancels,0) as cancels, coalesce(s.cancel_value,0) as cancel_value, coalesce(s.nc_value,0) as nc_value,
               coalesce(d.disc_bills,0) as disc_bills, coalesce(d.disc_value,0) as disc_value, coalesce(bl.bills,0) as bills, coalesce(bl.billed_value,0) as billed_value, coalesce(bl.reopens,0) as reopens, coalesce(bl.reprints,0) as reprints, coalesce(bl.voids,0) as voids
        from users u left join sales s on s.uid = u.id left join disc d on d.uid = u.id left join billed bl on bl.uid = u.id
        where coalesce(s.orders,0) + coalesce(bl.bills,0) + coalesce(d.disc_bills,0) > 0`,
  );
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    role: String(r.role),
    orders: n(r.orders),
    punched: n(r.punched),
    cancels: n(r.cancels),
    cancelValue: n(r.cancel_value),
    ncValue: n(r.nc_value),
    discBills: n(r.disc_bills),
    discValue: n(r.disc_value),
    bills: n(r.bills),
    billedValue: n(r.billed_value),
    reopens: n(r.reopens),
    reprints: n(r.reprints),
    voids: n(r.voids),
  }));
}
