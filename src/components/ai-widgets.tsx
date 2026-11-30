"use client";

import * as React from "react";
import { Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EngineNote, StatusBadge } from "@/components/kit";
import type { Answer } from "@/server/ai";
import { askAction, reviewDraftAction, saveReplyAction } from "@/actions/ai";
import { useHydrated } from "@/components/use-hydrated";

const SUGGESTIONS = ["What were sales yesterday?", "Top items this week", "Which dishes are not selling this month?", "When are we busiest?", "Food cost last 30 days", "How much did we waste this month?", "Swiggy vs Zomato vs dine-in this month", "Who is the best captain this month?", "Low stock", "Discounts last week"];

export function AskData({ llm }: { llm: boolean }) {
  const hydrated = useHydrated();
  const [q, setQ] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [answers, setAnswers] = React.useState<{ q: string; a: Answer }[]>([]);
  const ask = async (question: string) => {
    if (!question.trim()) return;
    setBusy(true);
    try {
      const r = await askAction({ question });
      if (r.error) toast.error(r.error);
      else setAnswers((x) => [{ q: question, a: r.data as Answer }, ...x].slice(0, 6));
      setQ("");
    } catch {
      toast.error("Network problem");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3">
      <EngineNote engine={llm ? "llm" : "rules"}>{llm ? "An AI model is configured: answers are phrased by it using only aggregated figures (no guest names or phones)." : "No AI model is configured, so answers come from the built-in question matcher over your live figures (no cost, works offline). Set AI_BASE_URL, AI_API_KEY and AI_MODEL to add an AI model."}</EngineNote>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask in plain English or Hinglish, e.g. “kal ki sales kitni thi?”" className="h-10 min-w-0 flex-1 rounded-lg border bg-white px-3 text-sm" aria-label="Question" data-testid="ask-input" />
        <Button type="submit" disabled={busy || !hydrated} data-testid="ask-submit">
          <Send /> Ask
        </Button>
      </form>
      <div className="flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" disabled={!hydrated} onClick={() => ask(s)} className="rounded-full border bg-white px-2.5 py-1 text-xs hover:bg-stone-50">
            {s}
          </button>
        ))}
      </div>
      {answers.map(({ q: question, a }, i) => (
        <div key={i} className="rounded-lg border bg-white p-3 text-sm" data-testid="ask-answer">
          <p className="text-xs text-muted-foreground">
            “{question}” · {a.period} · {a.engine === "llm" ? "AI model" : "built-in engine"}
          </p>
          <p className="mt-1">{a.text}</p>
          {a.table && a.table.rows.length > 0 && (
            <table className="mt-2 w-full text-xs">
              <thead className="text-left text-muted-foreground">
                <tr>
                  {a.table.head.map((h) => (
                    <th key={h} className="py-1 pr-2 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {a.table.rows.slice(0, 12).map((r, k) => (
                  <tr key={k} className="border-t">
                    {r.map((c, j) => (
                      <td key={j} className="py-1 pr-2 tabular">
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
    </div>
  );
}

export function ReviewReplies({ reviews }: { reviews: { id: string; platform: string; rating: number; author: string; text: string; reply: string; at: string }[] }) {
  const [drafts, setDrafts] = React.useState<Record<string, { reply: string; engine: string; sentiment: string; aspects: string[] }>>({});
  const [busy, setBusy] = React.useState<string | null>(null);
  const draft = async (id: string) => {
    setBusy(id);
    const r = await reviewDraftAction({ id }).catch(() => null);
    setBusy(null);
    if (!r || r.error) return toast.error(r?.error ?? "Network problem");
    setDrafts((d) => ({ ...d, [id]: r.data as never }));
  };
  const save = async (id: string) => {
    setBusy(id);
    const r = await saveReplyAction({ id, reply: drafts[id].reply }).catch(() => null);
    setBusy(null);
    if (!r || r.error) return toast.error(r?.error ?? "Network problem");
    toast.success(r.message ?? "Saved");
  };
  return (
    <ul className="grid gap-3">
      {reviews.map((r) => (
        <li key={r.id} className="rounded-lg border bg-white p-3 text-sm" data-testid="review">
          <p className="flex flex-wrap items-center gap-2">
            <b>{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</b> {r.author} · {r.platform} · {new Date(r.at).toLocaleDateString("en-IN")}
          </p>
          <p className="mt-1">{r.text}</p>
          {r.reply && <p className="mt-2 rounded bg-stone-50 p-2 text-xs">Replied: {r.reply}</p>}
          {!r.reply && !drafts[r.id] && (
            <Button size="sm" variant="outline" className="mt-2" disabled={busy === r.id} onClick={() => draft(r.id)} data-testid="draft-reply">
              <Sparkles /> Draft reply
            </Button>
          )}
          {drafts[r.id] && (
            <div className="mt-2 grid gap-2">
              <p className="flex flex-wrap gap-1 text-xs">
                <StatusBadge status={drafts[r.id].sentiment === "positive" ? "ok" : drafts[r.id].sentiment === "negative" ? "high" : "medium"} label={drafts[r.id].sentiment} />
                {drafts[r.id].aspects.map((a) => (
                  <span key={a} className="rounded border px-1.5">
                    {a}
                  </span>
                ))}
                <span className="text-muted-foreground">· {drafts[r.id].engine === "llm" ? "AI model draft" : "built-in template draft (no AI model configured)"}</span>
              </p>
              <textarea value={drafts[r.id].reply} onChange={(e) => setDrafts((d) => ({ ...d, [r.id]: { ...d[r.id], reply: e.target.value } }))} className="min-h-24 rounded-lg border p-2 text-sm" aria-label="Reply draft" data-testid="reply-text" />
              <div className="flex gap-2">
                <Button size="sm" disabled={busy === r.id} onClick={() => save(r.id)}>
                  Save reply
                </Button>
                <Button size="sm" variant="outline" onClick={() => navigator.clipboard?.writeText(drafts[r.id].reply).then(() => toast.success("Copied"))}>
                  Copy
                </Button>
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
