"use client";

import * as React from "react";

const FOCUSABLE = 'a[href],summary,button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Modal behaviour for hand-rolled overlays: while `active`, Tab/Shift+Tab wrap inside `ref`, Escape calls
 * `onEscape`, and focus returns to whatever had it before the overlay opened (Radix dialogs do this already).
 */
export function useFocusTrap(ref: React.RefObject<HTMLElement | null>, active: boolean, onEscape?: () => void) {
  const esc = React.useRef(onEscape);
  React.useEffect(() => {
    esc.current = onEscape;
  });
  React.useEffect(() => {
    if (!active) return;
    const opener = document.activeElement as HTMLElement | null;
    const root0 = ref.current;
    if (root0 && !root0.contains(opener)) root0.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (e: KeyboardEvent) => {
      const root = ref.current;
      if (!root) return;
      // A nested modal (e.g. a Radix dialog portalled outside `root`) owns Tab/Escape while it has focus.
      const owner = (e.target as Element | null)?.closest?.('[role="dialog"],[role="alertdialog"]');
      if (owner && owner !== root) return;
      if (e.key === "Escape") {
        esc.current?.();
        return;
      }
      if (e.key !== "Tab") return;
      const nodes = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const cur = document.activeElement as HTMLElement | null;
      if (!cur || !root.contains(cur)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && cur === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && cur === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [active, ref]);
}
