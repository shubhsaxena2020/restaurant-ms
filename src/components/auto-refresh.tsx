"use client";

import { useAutoRefresh } from "@/components/order/use-act";

/** Drop-in: re-renders the surrounding server page every `ms` while visible. */
export function AutoRefresh({ ms }: { ms: number }) {
  useAutoRefresh(ms);
  return null;
}
