import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { login, type Who } from "./helpers";

/** Each staff role's landing page (what the role actually sees after sign-in). */
const ROLES: { who: Who; path: string }[] = [
  { who: "owner", path: "/dashboard" },
  { who: "manager", path: "/dashboard" },
  { who: "captain", path: "/captain" },
  { who: "cashier", path: "/pos" },
  { who: "kitchen", path: "/kds" },
  { who: "inventory", path: "/inventory" },
];
const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
];
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function scan(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  return { bad, all: r.violations };
}

for (const { who, path } of ROLES) {
  for (const vp of VIEWPORTS) {
    test(`axe: ${who} ${path} @ ${vp.name} has 0 serious/critical violations`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await login(page, who);
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const { bad, all } = await scan(page);
      console.log(`AXE ${who} ${vp.name} serious/critical=${bad.length} total=${all.length} ${bad.map((v) => v.id + "x" + v.nodes.length).join(",")}`);
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
}

test("skip link is first focusable and moves focus to main", async ({ page }) => {
  await login(page, "owner");
  await page.goto("/dashboard");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#main")).toBeFocused();
});

test("command palette: Ctrl+K, arrows, Enter navigates; Esc returns focus to the opener", async ({ page }) => {
  await login(page, "owner");
  await page.goto("/dashboard");
  const opener = page.getByRole("button", { name: /Open command palette/ });
  await opener.focus();
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  await expect(dialog).toBeVisible();
  await expect(page.getByPlaceholder("Search pages and actions…")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  // reopen with the mouse-less path, move with arrows, Enter navigates
  await page.keyboard.press("Control+k");
  await expect(dialog).toBeVisible();
  // fill (not type): with an empty query single keys are quick-action shortcuts
  await page.getByPlaceholder("Search pages and actions…").fill("Reports");
  const target = dialog.getByRole("option", { name: /Reports/ });
  for (let i = 0; i < 8 && (await target.first().getAttribute("aria-selected")) !== "true"; i++) await page.keyboard.press("ArrowDown");
  await expect(target.first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/reports/);
  await expect(dialog).toBeHidden();
});

test("sidebar More folds with Enter and Space; Tab never traps", async ({ page }) => {
  await login(page, "owner");
  await page.goto("/dashboard");
  const more = page.locator("aside summary", { hasText: /More \(/ }).first();
  const details = page.locator("aside details").first();
  await more.focus();
  const before = await details.evaluate((d) => (d as HTMLDetailsElement).open);
  await page.keyboard.press("Enter");
  expect(await details.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(!before);
  await page.keyboard.press("Space");
  expect(await details.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(before);

  // tab through the page: focus must keep moving and eventually leave the sidebar
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab");
    seen.add(await page.evaluate(() => { const e = document.activeElement as HTMLElement; return `${e.tagName}|${e.getAttribute("href") ?? e.getAttribute("aria-label") ?? e.textContent?.slice(0, 20)}`; }));
  }
  expect(seen.size).toBeGreaterThan(20);
});

test("mobile menu: focus moves in, Esc closes and returns focus, closed menu is not tabbable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "owner");
  await page.goto("/dashboard");
  const opener = page.getByRole("button", { name: "Open menu" });
  const menu = page.getByRole("dialog", { name: "Menu" });
  // closed: nothing inside the menu can take focus
  await expect(menu.getByRole("link", { name: "Dashboard" })).toBeHidden();
  await opener.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("button", { name: "Close menu" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu.getByRole("link", { name: "Dashboard" })).toBeHidden();
  await expect(opener).toBeFocused();
});
