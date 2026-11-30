import type { Role } from "@/db/schema";
export type { Role };

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  captain: "Captain",
  cashier: "Cashier",
  kitchen: "Kitchen",
  inventory: "Inventory",
};

const ALL: Role[] = ["owner", "manager", "captain", "cashier", "kitchen", "inventory"];
const MGMT: Role[] = ["owner", "manager"];
const FRONT: Role[] = ["owner", "manager", "captain", "cashier"];
const TILL: Role[] = ["owner", "manager", "cashier"];

/** Single source of truth for authorisation (checked server-side on every page, action and route). */
export const PERMISSIONS = {
  "dashboard.view": TILL,
  "dashboard.sales": MGMT,
  "floor.view": FRONT,
  "orders.take": FRONT,
  "orders.view": FRONT,
  "pos.use": TILL,
  "orders.cancel_unsent": FRONT,
  "orders.cancel_sent": MGMT,
  "orders.complimentary": MGMT,
  "kds.view": ["owner", "manager", "kitchen"],
  "menu.availability": ["owner", "manager", "cashier", "kitchen"],
  "bills.print": FRONT,
  "bills.settle": TILL,
  "bills.discount": TILL,
  "bills.discount_unlimited": MGMT,
  "bills.reopen": MGMT,
  "bills.void": MGMT,
  "dayclose.close": TILL,
  "dayclose.reopen": ["owner"],
  "online.view": ["owner", "manager", "cashier", "kitchen", "captain"],
  "online.manage": TILL,
  "qr.manage": FRONT,
  "menu.view": ["owner", "manager", "inventory"],
  "menu.manage": MGMT,
  "inventory.view": ["owner", "manager", "inventory", "kitchen", "cashier"],
  "inventory.manage": ["owner", "manager", "inventory"],
  "inventory.wastage": ["owner", "manager", "inventory", "kitchen"],
  "customers.view": TILL,
  "customers.lookup": FRONT,
  "customers.edit": TILL,
  "reservations.manage": FRONT,
  "clock.self": ALL,
  "staff.manage": MGMT,
  "reports.view": MGMT,
  "ai.view": MGMT,
  "ai.reorder": ["owner", "manager", "inventory"],
  "settings.manage": ["owner"],
  "settings.ops": MGMT,
  "audit.view": ["owner"],
  "outlets.all": ["owner"],
} satisfies Record<string, Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, perm: Permission): boolean {
  return (PERMISSIONS[perm] as Role[]).includes(role);
}

/** Where each role lands after signing in. */
export function homeFor(role: Role): string {
  switch (role) {
    case "captain":
      return "/captain";
    case "kitchen":
      return "/kds";
    case "inventory":
      return "/inventory";
    case "cashier":
      return "/pos";
    default:
      return "/dashboard";
  }
}
