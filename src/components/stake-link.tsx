"use client";

import * as React from "react";
import Link from "next/link";

/**
 * Primary CTA whose concrete stake appears on hover and keyboard focus (announced as its description).
 * WCAG 1.4.13: the tip can be hovered without vanishing, and Escape dismisses it until pointer/focus leaves.
 */
export function StakeLink({ href, label, stake, id, className }: { href: string; label: string; stake: string; id: string; className: string }) {
  const [dismissed, setDismissed] = React.useState(false);
  const tip = `${id}-stake`;
  return (
    <span
      className="group relative inline-flex"
      onKeyDown={(e) => { if (e.key === "Escape") setDismissed(true); }}
      onMouseLeave={() => setDismissed(false)}
      onBlur={() => setDismissed(false)}
    >
      <Link href={href} prefetch={false} className={className} aria-describedby={tip} data-testid="primary-cta">{label}</Link>
      <span className={`invisible absolute right-0 top-full z-20 pt-1 ${dismissed ? "" : "group-focus-within:visible group-hover:visible"}`}>
        <span id={tip} role="tooltip" data-testid="primary-cta-stake" className="block whitespace-nowrap rounded-md bg-stone-900 px-2.5 py-1.5 text-[12px] font-medium text-white shadow-md">
          {label} · {stake}
        </span>
      </span>
    </span>
  );
}
