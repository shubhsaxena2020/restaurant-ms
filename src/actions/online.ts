"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { aggregatorOrders, bills, customers, kots, qrOrders, reviews, tableRequests } from "@/db/schema";
import { run, UserError, type ActionState } from "@/lib/action";
import { AuthzError, clientIp, requirePerm, type SessionUser } from "@/lib/auth";
import { opOutlet } from "@/lib/outlet";
import { rateLimit } from "@/lib/rate-limit";
import { ipHash, verifyBillToken, verifyTableToken } from "@/lib/sign";
import { bumpKot, recallKot } from "@/server/kitchen";
import { acceptAggregatorOrder, acceptQrOrder, advanceAggregatorOrder, closeTableRequest, createTableRequest, placeQrOrder, rejectAggregatorOrder, rejectQrOrder, simulateAggregatorOrder } from "@/server/online";

const Uuid = z.uuid();
const actor = (u: SessionUser) => ({ userId: u.id, userName: u.name });
function assertOutlet(u: SessionUser, outletId: string) {
  if (u.role !== "owner" && u.outletId && u.outletId !== outletId) throw new AuthzError("This belongs to another outlet.");
}

export async function simulateOrderAction(input: { platform?: "swiggy" | "zomato" }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("online.manage");
    const db = await getDb();
    const r = await simulateAggregatorOrder(db, await opOutlet(db, u), input.platform);
    return { ok: true, message: `New ${r.order.platform} order ${r.order.externalId} received` };
  });
}

async function aggOutlet(id: string) {
  const db = await getDb();
  const [a] = await db.select({ outletId: aggregatorOrders.outletId }).from(aggregatorOrders).where(eq(aggregatorOrders.id, id)).limit(1);
  if (!a) throw new UserError("Order not found.");
  return a.outletId;
}

export async function acceptAggAction(input: { id: string; prepMinutes?: number }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("online.manage");
    const id = Uuid.parse(input.id);
    assertOutlet(u, await aggOutlet(id));
    await acceptAggregatorOrder(await getDb(), { id, prepMinutes: input.prepMinutes ? z.number().int().min(5).max(90).parse(input.prepMinutes) : undefined }, actor(u));
    return { ok: true, message: "Accepted. KOT sent to the kitchen and 9(5) bill created." };
  });
}

export async function rejectAggAction(input: { id: string; reason: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("online.manage");
    const id = Uuid.parse(input.id);
    assertOutlet(u, await aggOutlet(id));
    await rejectAggregatorOrder(await getDb(), { id, reason: String(input.reason ?? "").slice(0, 80) }, actor(u));
    return { ok: true, message: "Order rejected" };
  });
}

export async function advanceAggAction(input: { id: string; to: "ready" | "picked_up" | "delivered" }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("online.view");
    const id = Uuid.parse(input.id);
    assertOutlet(u, await aggOutlet(id));
    const to = z.enum(["ready", "picked_up", "delivered"]).parse(input.to);
    await advanceAggregatorOrder(await getDb(), { id, to }, actor(u));
    return { ok: true, message: to === "ready" ? "Marked food ready" : to === "picked_up" ? "Rider picked up" : "Delivered" };
  });
}

async function qrOutlet(id: string) {
  const db = await getDb();
  const [q] = await db.select({ outletId: qrOrders.outletId }).from(qrOrders).where(eq(qrOrders.id, id)).limit(1);
  if (!q) throw new UserError("QR order not found.");
  return q.outletId;
}

export async function acceptQrAction(input: { id: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("qr.manage");
    const id = Uuid.parse(input.id);
    assertOutlet(u, await qrOutlet(id));
    await acceptQrOrder(await getDb(), { id }, actor(u));
    return { ok: true, message: "QR order accepted and sent to the kitchen" };
  });
}

export async function rejectQrAction(input: { id: string; reason: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("qr.manage");
    const id = Uuid.parse(input.id);
    assertOutlet(u, await qrOutlet(id));
    await rejectQrOrder(await getDb(), { id, reason: String(input.reason ?? "Declined") }, actor(u));
    return { ok: true, message: "QR order declined" };
  });
}

export async function closeRequestAction(input: { id: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("floor.view");
    const db = await getDb();
    const id = Uuid.parse(input.id);
    const [r] = await db.select({ outletId: tableRequests.outletId }).from(tableRequests).where(eq(tableRequests.id, id)).limit(1);
    if (!r) throw new UserError("Request not found.");
    assertOutlet(u, r.outletId);
    await closeTableRequest(db, { id }, actor(u));
  });
}

// ---------------- Kitchen display ----------------

export async function bumpAction(input: { kotId: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("kds.view");
    const db = await getDb();
    const id = Uuid.parse(input.kotId);
    const [k] = await db.select({ outletId: kots.outletId }).from(kots).where(eq(kots.id, id)).limit(1);
    if (!k) throw new UserError("Ticket not found.");
    assertOutlet(u, k.outletId);
    const s = await bumpKot(db, { kotId: id, outletId: k.outletId }, actor(u));
    return { ok: true, data: { status: s } };
  });
}

export async function recallAction(input: { kotId: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("kds.view");
    const db = await getDb();
    const id = Uuid.parse(input.kotId);
    const [k] = await db.select({ outletId: kots.outletId }).from(kots).where(eq(kots.id, id)).limit(1);
    if (!k) throw new UserError("Ticket not found.");
    assertOutlet(u, k.outletId);
    await recallKot(db, { kotId: id, outletId: k.outletId });
    return { ok: true, message: "Ticket recalled" };
  });
}

// ---------------- Public: guest QR ordering (no login) ----------------

export async function guestOrderAction(input: { token: string; order: unknown }): Promise<ActionState> {
  return run(async () => {
    const tableId = verifyTableToken(String(input.token ?? ""));
    if (!tableId) throw new UserError("This QR code is not valid. Please ask a waiter.");
    const ip = await clientIp();
    if (!rateLimit(`qr-ip:${ip}`, 20, 10 * 60_000).ok || !rateLimit(`qr-table:${tableId}`, 12, 10 * 60_000).ok) throw new UserError("Too many orders from this table. Please call a waiter.");
    const q = await placeQrOrder(await getDb(), { tableId, input: input.order as never, ipHash: ipHash(ip) });
    return { ok: true, message: "Order sent! A waiter will confirm it shortly.", data: { id: q.id } };
  });
}

export async function guestRequestAction(input: { token: string; kind: "waiter" | "bill" | "water" }): Promise<ActionState> {
  return run(async () => {
    const tableId = verifyTableToken(String(input.token ?? ""));
    if (!tableId) throw new UserError("This QR code is not valid.");
    const ip = await clientIp();
    if (!rateLimit(`qr-req:${ip}`, 15, 10 * 60_000).ok) throw new UserError("Please wait a moment before asking again.");
    await createTableRequest(await getDb(), { tableId, kind: z.enum(["waiter", "bill", "water"]).parse(input.kind) });
    return { ok: true, message: input.kind === "bill" ? "We'll bring your bill." : input.kind === "water" ? "Water is on its way." : "A waiter is coming." };
  });
}

/** Guest feedback from the e-bill: one per bill, stored as an in-house review (feeds the review-reply drafts). */
export async function guestFeedbackAction(input: { token: string; rating: number; text: string }): Promise<ActionState> {
  return run(async () => {
    const billId = verifyBillToken(String(input.token ?? ""));
    if (!billId) throw new UserError("This link is not valid.");
    const ip = await clientIp();
    if (!rateLimit(`fb:${ip}`, 10, 10 * 60_000).ok) throw new UserError("Please try again in a few minutes.");
    const rating = z.number().int().min(1).max(5).parse(input.rating);
    const text = String(input.text ?? "").trim().slice(0, 500);
    const db = await getDb();
    const [b] = await db.select({ outletId: bills.outletId, customerId: bills.customerId, status: bills.status }).from(bills).where(eq(bills.id, billId)).limit(1);
    if (!b || b.status !== "settled") throw new UserError("Feedback opens once the bill is paid.");
    const [c] = b.customerId ? await db.select({ name: customers.name }).from(customers).where(eq(customers.id, b.customerId)).limit(1) : [undefined];
    const author = c?.name ? `${c.name.split(" ")[0]} ${c.name.split(" ")[1]?.[0] ?? ""}`.trim() : "Guest";
    const inserted = await db
      .insert(reviews)
      .values({ outletId: b.outletId, platform: "In-house (e-bill)", rating, author, text: text || (rating >= 4 ? "Good experience." : "No comment."), billId })
      .onConflictDoNothing()
      .returning({ id: reviews.id });
    if (!inserted.length) throw new UserError("Feedback for this bill was already received. Thank you!");
    return { ok: true, message: "Thank you!" };
  });
}
