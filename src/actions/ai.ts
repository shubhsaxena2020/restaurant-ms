"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { reviews } from "@/db/schema";
import { run, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requirePerm } from "@/lib/auth";
import { draftReviewReply } from "@/lib/ai/engines";
import { scopeOutlet } from "@/lib/outlet";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import { businessDate } from "@/lib/time";
import { askData, callLlm, llmConfig } from "@/server/ai";

export async function askAction(input: { question: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("ai.view");
    const q = String(input.question ?? "").trim().slice(0, 300);
    if (q.length < 3) throw new UserError("Type a question.");
    if (!rateLimit(`ask:${u.id}`, 30, 60_000).ok) throw new UserError("Too many questions in a minute. Please wait.");
    const db = await getDb();
    const cfg = await getSettings(db, ["ops"]);
    const a = await askData(db, { question: q, outletId: await scopeOutlet(u), today: businessDate(new Date(), cfg.ops.dayCutoffHour), userId: u.id });
    return { ok: true, data: a };
  });
}

export async function reviewDraftAction(input: { id: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("ai.view");
    const db = await getDb();
    const [r] = await db.select().from(reviews).where(eq(reviews.id, String(input.id))).limit(1);
    if (!r) throw new UserError("Review not found.");
    const { brand } = await getSettings(db, ["brand"]);
    const d = draftReviewReply({ text: r.text, rating: r.rating, author: r.author }, brand.name);
    let reply = d.reply;
    let engine: "rules" | "llm" = "rules";
    if (llmConfig()) {
      const out = await callLlm(db, "review_reply", `You write short, warm, specific replies to restaurant reviews for ${brand.name} (India). Never invent facts, offers or names. Max 70 words. Keep the commitments in the draft.`, JSON.stringify({ rating: r.rating, review: r.text.slice(0, 800), draft: d.reply }), u.id);
      if (out) {
        reply = out;
        engine = "llm";
      }
    }
    return { ok: true, data: { reply, engine, sentiment: d.sentiment, aspects: d.aspects } };
  });
}

export async function saveReplyAction(input: { id: string; reply: string }): Promise<ActionState> {
  return run(async () => {
    const u = await requirePerm("ai.view");
    const reply = String(input.reply ?? "").trim().slice(0, 1000);
    if (reply.length < 5) throw new UserError("The reply is empty.");
    const db = await getDb();
    await db.update(reviews).set({ reply, repliedAt: new Date() }).where(eq(reviews.id, String(input.id)));
    await audit(db, { userId: u.id, userName: u.name, action: "review.reply", entity: "review", entityId: String(input.id) });
    revalidatePath("/ai");
    return { ok: true, message: "Reply saved. Paste it on the review platform." };
  });
}
