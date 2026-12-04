import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { login, type Who } from "./helpers";

/**
 * axe (WCAG 2.0/2.1/2.2 A+AA) on every page each role can reach beyond its landing page (see a11y.spec.ts),
 * plus the login page. Desktop covers every page; mobile (390x844) covers a representative subset (`m: true`).
 * Detail pages are discovered from the first matching link on their list page.
 */
type P = { path: string; m?: boolean; detail?: { list: string; match: RegExp } };

const ORDER_DETAIL = { list: "/orders", match: /^\/orders\/[^/?#]+$/ };
const MGMT_PAGES: P[] = [
  { path: "/dashboard", m: true },
  { path: "/floor" },
  { path: "/orders", m: true },
  { path: "/orders/[id]", m: true, detail: ORDER_DETAIL },
  { path: "/pos", m: true },
  { path: "/online" },
  { path: "/menu", m: true },
  { path: "/menu/[id]", detail: { list: "/menu", match: /^\/menu\/[^/?#]+$/ } },
  { path: "/inventory", m: true },
  { path: "/customers", m: true },
  { path: "/customers/[id]", detail: { list: "/customers", match: /^\/customers\/[^/?#]+$/ } },
  { path: "/reservations" },
  { path: "/day-close", m: true },
  { path: "/reports", m: true },
  { path: "/ai" },
  { path: "/staff", m: true },
  { path: "/settings", m: true },
  { path: "/settings/qr", detail: { list: "/settings?tab=floor", match: /^\/settings\/qr\?outlet=/ } },
  { path: "/account", m: true },
  { path: "/clock" },
];
const PAGES: Partial<Record<Who, P[]>> = {
  owner: [...MGMT_PAGES, { path: "/audit", m: true }],
  manager: MGMT_PAGES,
  cashier: [
    { path: "/dashboard" }, { path: "/floor" }, { path: "/orders", m: true }, { path: "/orders/[id]", detail: ORDER_DETAIL },
    { path: "/online" }, { path: "/customers", m: true }, { path: "/reservations" }, { path: "/day-close", m: true },
    { path: "/inventory" }, { path: "/account", m: true }, { path: "/clock" },
  ],
  captain: [{ path: "/floor", m: true }, { path: "/orders", m: true }, { path: "/orders/[id]", detail: ORDER_DETAIL }, { path: "/online" }, { path: "/reservations", m: true }, { path: "/account", m: true }, { path: "/clock" }],
  kitchen: [{ path: "/online", m: true }, { path: "/inventory", m: true }, { path: "/account", m: true }, { path: "/clock" }],
  inventory: [{ path: "/menu", m: true }, { path: "/account", m: true }, { path: "/clock" }],
};
const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
];
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function scan(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
}

async function resolve(page: Page, p: P): Promise<string | null> {
  if (!p.detail) return p.path;
  await page.goto(p.detail.list);
  await page.waitForLoadState("networkidle");
  const hrefs = await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
  return hrefs.find((h) => p.detail!.match.test(h)) ?? null;
}

for (const [who, pages] of Object.entries(PAGES) as [Who, P[]][]) {
  for (const vp of VIEWPORTS) {
    test(`axe pages: ${who} @ ${vp.name} has 0 serious/critical violations`, async ({ page }) => {
      test.setTimeout(300_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await login(page, who);
      const failures: string[] = [];
      for (const p of pages.filter((x) => vp.name === "desktop" || x.m)) {
        const url = await resolve(page, p);
        if (!url) { failures.push(`${p.path}: no detail link found on ${p.detail!.list}`); continue; }
        await page.goto(url);
        await page.waitForLoadState("networkidle");
        const bad = await scan(page);
        console.log(`AXE ${who} ${vp.name} ${p.path} serious/critical=${bad.length} ${bad.map((v) => v.id + "x" + v.nodes.length).join(",")}`);
        for (const v of bad) failures.push(`${p.path} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
      }
      expect(failures).toEqual([]);
    });
  }
}

for (const vp of VIEWPORTS) {
  test(`axe pages: login @ ${vp.name} has 0 serious/critical violations`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    const bad = await scan(page);
    console.log(`AXE login ${vp.name} serious/critical=${bad.length} ${bad.map((v) => v.id + "x" + v.nodes.length).join(",")}`);
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);

    // failed sign-in: the error is announced (role=alert) and the fields are labelled
    await page.getByLabel("Email or mobile number").fill("owner@kesar.demo");
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Wrong email/mobile or password" })).toBeVisible();
    expect((await scan(page)).map((v) => v.id)).toEqual([]);
  });
}
