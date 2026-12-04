import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Coffee } from "lucide-react";
import { getUser } from "@/lib/auth";
import { getDb } from "@/db";
import { getSetting } from "@/lib/settings";
import { homeFor } from "@/lib/permissions";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const DEMO = [
  ["Owner", "owner@kesar.demo", "Owner@2026"],
  ["Manager", "manager@kesar.demo", "Manager@2026"],
  ["Captain (phone app)", "captain@kesar.demo", "Captain@2026"],
  ["Cashier (POS)", "cashier@kesar.demo", "Cashier@2026"],
  ["Kitchen (KDS)", "kitchen@kesar.demo", "Kitchen@2026"],
  ["Inventory", "inventory@kesar.demo", "Inventory@2026"],
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [u, sp] = await Promise.all([getUser(), searchParams]);
  if (u) redirect(homeFor(u.role));
  const brand = await getSetting(await getDb(), "brand");
  const showDemo = process.env.SHOW_DEMO_BANNER === "1";
  return (
    <div className="grid min-h-screen lg:grid-cols-2" style={{ ["--brand" as string]: brand.primaryColor }}>
      <div className="relative hidden overflow-hidden bg-stone-950 p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -top-24 -right-24 size-96 rounded-full bg-[var(--brand)] opacity-30 blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-[var(--brand)]">
            <Coffee className="size-5" />
          </span>
          <span className="text-lg font-semibold">{brand.name}</span>
        </div>
        <div className="relative">
          <p className="text-4xl leading-tight font-semibold tracking-tight">{brand.tagline}</p>
          <p className="mt-4 max-w-md text-stone-400">Tables, KOTs, kitchen display, GST bills, Swiggy/Zomato orders, stock, guests and reports: one system for every outlet.</p>
        </div>
        <p className="relative text-xs text-stone-400">Restaurant MS</p>
      </div>
      <div className="flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <span className="flex size-10 items-center justify-center rounded-xl bg-[var(--brand)] text-white">
              <Coffee className="size-5" />
            </span>
            <p className="mt-3 text-lg font-semibold">{brand.name}</p>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">Use your email or mobile number.</p>
          <LoginForm next={sp.next ?? ""} />
          {showDemo && (
            <div className="mt-6 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900" data-testid="demo-logins">
              <p className="font-semibold">Demo logins (fictional restaurant and data)</p>
              <ul className="mt-1 space-y-0.5">
                {DEMO.map(([r, e, p]) => (
                  <li key={e}>
                    {r}: {e} · {p}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
