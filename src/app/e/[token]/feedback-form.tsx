"use client";

import * as React from "react";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { guestFeedbackAction } from "@/actions/online";

export function FeedbackForm({ token, done, brand }: { token: string; done: boolean; brand: string }) {
  const [rating, setRating] = React.useState(0);
  const [text, setText] = React.useState("");
  const [sent, setSent] = React.useState(done);
  const [busy, setBusy] = React.useState(false);
  if (sent) return <p className="rounded-xl bg-white p-4 text-center text-sm" data-testid="feedback-done">Thank you for your feedback!</p>;
  return (
    <section className="grid gap-3 rounded-xl bg-white p-4" data-testid="feedback-form">
      <p className="text-sm font-semibold">How was your meal at {brand}?</p>
      <div className="flex justify-center gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)} className="p-1">
            <Star className={cn("size-8", n <= rating ? "fill-amber-400 text-amber-400" : "text-stone-300")} />
          </button>
        ))}
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, 500))} placeholder="Tell us what you liked or what we should fix (optional)" className="min-h-20 rounded-lg border p-2 text-sm" aria-label="Comments" />
      <Button
        disabled={!rating || busy}
        onClick={async () => {
          setBusy(true);
          const r = await guestFeedbackAction({ token, rating, text }).catch(() => null);
          setBusy(false);
          if (!r || r.error) return toast.error(r?.error ?? "Network problem");
          setSent(true);
        }}
        data-testid="feedback-send"
      >
        Send feedback
      </Button>
    </section>
  );
}
