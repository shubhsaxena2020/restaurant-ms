import { expect, type Page } from "@playwright/test";

export const USERS = {
  owner: { id: "owner@kesar.demo", pw: "Owner@2026", home: /\/dashboard/ },
  manager: { id: "manager@kesar.demo", pw: "Manager@2026", home: /\/dashboard/ },
  managerKkd: { id: "manager.kkd@kesar.demo", pw: "Manager@2026", home: /\/dashboard/ },
  captain: { id: "captain@kesar.demo", pw: "Captain@2026", home: /\/captain/ },
  captainPhone: { id: "9000020012", pw: "Captain@2026", home: /\/captain/ },
  cashier: { id: "cashier@kesar.demo", pw: "Cashier@2026", home: /\/pos/ },
  kitchen: { id: "kitchen@kesar.demo", pw: "Kitchen@2026", home: /\/kds/ },
  inventory: { id: "inventory@kesar.demo", pw: "Inventory@2026", home: /\/inventory/ },
} as const;
export type Who = keyof typeof USERS;

export async function login(page: Page, who: Who) {
  const u = USERS[who];
  await page.goto("/login");
  await page.getByLabel("Email or mobile number").fill(u.id);
  await page.getByLabel("Password").fill(u.pw);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(u.home, { timeout: 45_000 });
}

/** A free table on the floor board (data-status="free"). */
export async function freeTable(page: Page, prefix = "") {
  const t = page.locator(`[data-testid^="table-${prefix}"][data-status="free"], [data-testid^="pos-table-${prefix}"]:has-text("free")`).first();
  await expect(t).toBeVisible();
  return t;
}

/** Adds dishes by short code through the menu search (Enter adds the first match). */
export async function addByCode(page: Page, code: string) {
  const search = page.getByTestId("menu-search");
  await search.fill(code);
  await expect(page.getByTestId("menu-item").first()).toContainText(/./);
  await page.getByTestId("menu-item").first().click();
  const dialogAdd = page.getByTestId("add-to-order");
  if (await dialogAdd.isVisible({ timeout: 1500 }).catch(() => false)) await dialogAdd.click();
  await search.fill("");
}
