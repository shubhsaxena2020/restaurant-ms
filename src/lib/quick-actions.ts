import { can, type Role } from "@/lib/permissions";

export type QuickAction = { id: string; label: string; href: string; key?: string };

/** Role-permitted quick actions, most valuable first. The first one is the dashboard's primary CTA. */
export function quickActionsFor(role: Role): QuickAction[] {
  const all: (QuickAction & { show: boolean })[] = [
    { id: "new-order", label: "New order", href: "/pos", key: "n", show: can(role, "pos.use") },
    { id: "new-order-captain", label: "New order", href: "/captain", key: "n", show: !can(role, "pos.use") && can(role, "orders.take") },
    { id: "floor", label: "Floor & tables", href: "/floor", key: "f", show: can(role, "floor.view") },
    { id: "online", label: "Online & QR orders", href: "/online", key: "o", show: can(role, "online.view") },
    { id: "reservation", label: "Reservations", href: "/reservations", key: "r", show: can(role, "reservations.manage") },
    { id: "bills", label: "Orders & bills", href: "/orders", key: "b", show: can(role, "orders.view") },
    { id: "day-close", label: "Day close", href: "/day-close", key: "d", show: can(role, "dayclose.close") },
  ];
  return all.filter((a) => a.show).map((a) => ({ id: a.id, label: a.label, href: a.href, key: a.key }));
}

/**
 * The concrete stake behind a primary CTA, shown on hover/focus. Only real, role-scoped
 * numbers: returns null when there is nothing meaningful to say (never an invented figure).
 * The CTA's visible label never changes; this is supplementary (aria-describedby) text.
 */
export function ctaStake(actionId: string, facts: { tablesFree: number; tablesTotal: number }): string | null {
  if ((actionId === "new-order" || actionId === "new-order-captain") && facts.tablesTotal > 0) {
    if (facts.tablesFree === 0) return `No free tables (${facts.tablesTotal} total)`;
    return `${facts.tablesFree} of ${facts.tablesTotal} tables free`;
  }
  return null;
}
