"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionState } from "@/lib/action";

/**
 * Calls a server action, shows its result as a toast and refreshes the server-rendered data.
 * Returns [run, pending]. `run` resolves to the action state (or null on a network failure).
 */
export function useAct() {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const runAct = React.useCallback(
    async <A,>(fn: (a: A) => Promise<ActionState>, arg: A, opts: { quiet?: boolean; refresh?: boolean; onOk?: (r: ActionState) => void } = {}): Promise<ActionState | null> => {
      setPending(true);
      try {
        const r = await fn(arg);
        if (r.error) toast.error(r.error);
        else if (r.message && !opts.quiet) toast.success(r.message);
        // Local state changes (e.g. clearing the cart) commit together with the refreshed server
        // data, so the screen never flashes an empty order in between.
        React.startTransition(() => {
          if (r.ok) opts.onOk?.(r);
          if (opts.refresh !== false) router.refresh();
        });
        return r;
      } catch {
        toast.error("Network problem. Check the connection and try again.");
        return null;
      } finally {
        setPending(false);
      }
    },
    [router],
  );
  return [runAct, pending] as const;
}

/** Re-renders the server page every `ms` while the tab is visible (live floor, captain, POS lists). */
export function useAutoRefresh(ms: number) {
  const router = useRouter();
  React.useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, ms);
    return () => clearInterval(t);
  }, [ms, router]);
}
