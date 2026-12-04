import Link from "next/link";
import { LogOut } from "lucide-react";
import { asc, eq } from "drizzle-orm";
import { requirePage } from "@/lib/auth";
import { can, ROLE_LABEL, type Permission } from "@/lib/permissions";
import { getDb } from "@/db";
import { outlets } from "@/db/schema";
import { getSetting } from "@/lib/settings";
import { opOutlet, scopeOutlet } from "@/lib/outlet";
import { OutletSwitcher, SideNav, type NavItem } from "@/components/nav";
import { logoutAction, switchOutletAction } from "@/actions/session";
import { pendingOnlineCount } from "@/server/views";
import { fmtDate, todayIST } from "@/lib/time";
import { CommandPalette, type PaletteGroup } from "@/components/command-palette";
import { quickActionsFor } from "@/lib/quick-actions";

const NAV: { href: string; label: string; icon: NavItem["icon"]; perm: Permission; group: string; secondary?: boolean; pinned?: boolean }[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard", perm: "dashboard.view", group: "Service" },
  { href: "/floor", label: "Floor & tables", icon: "floor", perm: "floor.view", group: "Service" },
  { href: "/pos", label: "POS (billing)", icon: "pos", perm: "pos.use", group: "Service" },
  { href: "/captain", label: "Captain app", icon: "captain", perm: "orders.take", group: "Service" },
  { href: "/kds", label: "Kitchen display", icon: "kds", perm: "kds.view", group: "Service" },
  { href: "/online", label: "Online & QR orders", icon: "online", perm: "online.view", group: "Service" },
  { href: "/orders", label: "Orders & bills", icon: "orders", perm: "orders.view", group: "Service" },
  { href: "/day-close", label: "Day close", icon: "dayclose", perm: "dayclose.close", group: "Service" },
  { href: "/reservations", label: "Reservations", icon: "reservations", perm: "reservations.manage", group: "Guests" },
  { href: "/customers", label: "Customers & loyalty", icon: "customers", perm: "customers.view", group: "Guests", secondary: true },
  { href: "/menu", label: "Menu & recipes", icon: "menu", perm: "menu.view", group: "Back office" },
  { href: "/inventory", label: "Inventory", icon: "inventory", perm: "inventory.view", group: "Back office" },
  { href: "/staff", label: "Staff & attendance", icon: "staff", perm: "staff.manage", group: "Back office" },
  { href: "/clock", label: "Clock in / out", icon: "clock", perm: "clock.self", group: "Back office", secondary: true },
  { href: "/reports", label: "Reports", icon: "reports", perm: "reports.view", group: "Insights" },
  { href: "/ai", label: "AI insights", icon: "ai", perm: "ai.view", group: "Insights", secondary: true },
  { href: "/settings", label: "Settings", icon: "settings", perm: "settings.ops", group: "Admin", pinned: true },
  { href: "/audit", label: "Audit log", icon: "audit", perm: "audit.view", group: "Admin", secondary: true },
];

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePage();
  const db = await getDb();
  const allOutlets = can(user.role, "outlets.all");
  const [brand, outletList, scoped, op] = await Promise.all([
    getSetting(db, "brand"),
    allOutlets ? db.select({ id: outlets.id, name: outlets.name }).from(outlets).where(eq(outlets.active, true)).orderBy(asc(outlets.createdAt)) : Promise.resolve([]),
    scopeOutlet(user),
    opOutlet(db, user),
  ]);
  const pending = can(user.role, "online.view") ? await pendingOnlineCount(db, op) : 0;
  const items: NavItem[] = NAV.filter((n) => can(user.role, n.perm)).map(({ href, label, icon, group, secondary, pinned }) => ({ href, label, icon, group, secondary, pinned, badge: href === "/online" ? pending : undefined }));
  const outletName = !allOutlets && user.outletId ? undefined : outletList.find((o) => o.id === (scoped ?? op))?.name;
  const palette: PaletteGroup[] = [
    { heading: "Quick actions", items: quickActionsFor(user.role).map((a) => ({ id: a.id, label: a.label, href: a.href, key: a.key })) },
    { heading: "Go to", items: items.map((i) => ({ id: i.href, label: i.label, href: i.href })) },
  ];
  return (
    <div style={{ ["--brand" as string]: brand.primaryColor, ["--brand-2" as string]: brand.accentColor }}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[60] focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:shadow">
        Skip to main content
      </a>
      <SideNav items={items} name={brand.shortName} tagline={outletName ?? brand.tagline} />
      <div className="lg:pl-60">
        {process.env.SHOW_DEMO_BANNER === "1" && (
          <div className="no-print bg-amber-300 px-4 py-1 text-center text-xs font-medium text-amber-950" data-testid="demo-banner">
            DEMO DATA · fictional restaurant, staff and guests · do not enter real guest information yet
          </div>
        )}
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b bg-white px-4 pl-14 lg:pl-8">
          <div className="flex min-w-0 items-center gap-3">
            <p className="hidden text-sm text-muted-foreground md:block">
              <span className="font-medium text-stone-900">{fmtDate(todayIST())}</span> IST
            </p>
            {allOutlets && outletList.length > 1 && <OutletSwitcher outlets={outletList} value={scoped ?? "all"} allowAll action={switchOutletAction} />}
          </div>
          <div className="flex items-center gap-1">
            <CommandPalette groups={palette} />
            <Link href="/account" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-stone-50">
              <span className="flex size-8 items-center justify-center rounded-full bg-stone-900 text-xs font-semibold text-white" aria-hidden>
                {user.name.replace(/\(.*?\)/g, "").trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("")}
              </span>
              <span className="sr-only">My account:</span>
              <span className="hidden leading-tight sm:block">
                <span className="block max-w-[180px] truncate text-sm font-medium text-stone-800" data-testid="current-user">
                  {user.name}
                </span>
                <span className="block text-xs text-muted-foreground" data-testid="current-role">
                  {ROLE_LABEL[user.role]}
                </span>
              </span>
            </Link>
            <form action={logoutAction}>
              <button className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-stone-600 hover:bg-stone-100" aria-label="Sign out">
                <LogOut className="size-4" aria-hidden />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </form>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto outline-none max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
