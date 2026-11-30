"use client";

import * as React from "react";

const noop = () => () => {};

/**
 * True once React has hydrated on this device (false during SSR and while JS is still loading).
 * Interactive buttons stay disabled until then, so a tap on a slow phone is never silently lost.
 */
export function useHydrated() {
  return React.useSyncExternalStore(noop, () => true, () => false);
}
