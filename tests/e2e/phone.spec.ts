import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("@phone captain app: open a free table, add items with a portion, send KOT", async ({ page }) => {
  await login(page, "captain");
  const free = page.locator('[data-testid^="table-"][data-status="free"]').first();
  await free.click();
  await page.getByRole("radio", { name: "3" }).click();
  await page.getByTestId("open-table").click();
  await expect(page).toHaveURL(/\/captain\/o\//);
  await page.getByTestId("toggle-menu").click();
  await page.getByTestId("menu-search").fill("Butter Chicken");
  await page.getByTestId("menu-item").first().click();
  await page.getByRole("button", { name: /Half/ }).click();
  await page.getByTestId("add-to-order").click();
  await page.getByTestId("menu-search").fill("Garlic Naan");
  await page.getByTestId("menu-item").first().click();
  await page.getByTestId("menu-item").first().click();
  await page.getByTestId("send-kot-sheet").click();
  await expect(page.getByTestId("order-items")).toContainText("Butter Chicken (Half)");
  await expect(page.getByTestId("order-items")).toContainText("2 × Garlic Naan");
  const width = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(width).toBeLessThanOrEqual(1);
  // Clean up so repeated runs never run out of free tables: a manager cancels the order (sent items need a manager).
  const orderId = page.url().split("/captain/o/")[1];
  const mgr = await page.context().browser()!.newPage();
  await login(mgr, "manager");
  await mgr.goto(`/orders/${orderId}`);
  await mgr.getByRole("button", { name: "Cancel order" }).click();
  await mgr.getByRole("radio", { name: "Guest changed mind" }).click();
  await mgr.getByTestId("reason-confirm").click();
  await expect(mgr.getByText("Order cancelled")).toBeVisible();
  await mgr.close();
});

test("@phone guest QR menu: order from the table, staff accepts, it reaches the kitchen", async ({ page, browser }) => {
  // The owner's sticker sheet holds each table's signed QR link.
  const owner = await browser.newPage();
  await login(owner, "owner");
  await owner.goto("/settings?tab=floor");
  // Kakadeo's sheet: its tables are not used by the other E2E flows.
  await owner.getByRole("link", { name: "Print table QR stickers" }).last().click();
  const href = await owner.getByRole("link", { name: "open" }).nth(1).getAttribute("href");
  await owner.close();
  const path = new URL(href!).pathname;

  await page.goto(path);
  await expect(page.getByTestId("guest-table")).toBeVisible();
  await page.getByTestId("menu-search").fill("Kulhad Chai");
  await page.getByTestId("menu-item").first().click();
  await page.getByTestId("menu-item").first().click();
  await page.getByTestId("guest-cart").click();
  await page.getByLabel("Your name").fill("E2E Guest");
  await page.getByTestId("guest-place").click();
  await expect(page.getByTestId("guest-order-status").first()).toHaveText(/Waiting for confirmation/);
  await page.getByTestId("call-waiter").click();
  await expect(page.getByText("A waiter is coming.")).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(width).toBeLessThanOrEqual(1);

  const staff = await browser.newPage();
  await login(staff, "managerKkd");
  await staff.goto("/online");
  const row = staff.getByTestId("qr-orders").locator("li").filter({ hasText: "E2E Guest" }).first();
  await row.getByTestId("accept-qr").click();
  await expect(staff.getByTestId("qr-orders").locator("li").filter({ hasText: "E2E Guest" }).first()).toContainText(/accepted/i);
  await staff.close();
  await expect(page.getByTestId("guest-order-status").first()).toHaveText("In the kitchen", { timeout: 20_000 });
});
