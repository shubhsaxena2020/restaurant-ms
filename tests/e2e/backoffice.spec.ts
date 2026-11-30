import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("owner: dashboard, reports with CSV, AI insights with built-in engine", async ({ page }) => {
  await login(page, "owner");
  await expect(page.getByTestId("kpi-sales")).toBeVisible();
  await page.goto("/reports?from=2026-10-01&to=2026-11-30");
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
  await expect(page.getByText("GST summary")).toBeVisible();
  const csv = await page.request.get("/api/reports/csv?r=items&from=2026-10-01&to=2026-11-30");
  expect(csv.ok()).toBeTruthy();
  expect(await csv.text()).toContain("Item,Category,Qty");
  const reg = await page.request.get("/api/reports/csv?r=register&from=2026-11-01&to=2026-11-30");
  expect(await reg.text()).toContain("Bill no,Outlet,Type");
  await page.goto("/ai");
  await expect(page.getByTestId("engine-note").first()).toBeVisible();
  await expect(page.getByTestId("menu-engineering")).toContainText(/Star|Plowhorse|Puzzle|Dog/);
  await expect(page.getByTestId("anomalies")).toContainText("Vikram Yadav");
  await expect(page.getByTestId("reorder")).toBeVisible();
  await page.getByTestId("ask-input").fill("What were sales yesterday?");
  await page.getByTestId("ask-submit").click();
  await expect(page.getByTestId("ask-answer").first()).toContainText("Net sales yesterday");
  await page.getByTestId("draft-reply").first().click();
  await expect(page.getByTestId("reply-text").first()).not.toHaveValue("");
});

test("owner: menu 86 toggle and dish editor food cost", async ({ page }) => {
  await login(page, "owner");
  await page.goto("/menu?q=Kesar Lassi");
  const sw = page.getByRole("switch", { name: "Kesar Lassi available" });
  await sw.click();
  await expect(page.getByText("Out of stock").first()).toBeVisible();
  await sw.click();
  await expect(page.getByRole("switch", { name: "Kesar Lassi available" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("link", { name: "Kesar Lassi" }).click();
  await expect(page.getByTestId("item-name")).toHaveValue("Kesar Lassi");
  await expect(page.getByText(/Recipe cost/)).toBeVisible();
});

test("inventory: purchase entry and wastage update stock", async ({ page }) => {
  await login(page, "inventory");
  await page.goto("/inventory?tab=purchase");
  await page.getByTestId("purchase-qty").first().fill("2");
  await page.getByTestId("save-purchase").click();
  await expect(page.getByText(/Purchase saved/)).toBeVisible();
  await page.goto("/inventory?tab=wastage");
  await page.getByLabel("Quantity").fill("0.5");
  await page.getByRole("button", { name: "Record wastage" }).click();
  await expect(page.getByText("Wastage recorded")).toBeVisible();
  await page.goto("/inventory?tab=moves");
  await expect(page.getByText("Wastage").first()).toBeVisible();
});

test("manager: reservations and waitlist", async ({ page }) => {
  await login(page, "manager");
  await page.goto("/reservations");
  await page.getByLabel("Guest name").fill("E2E Booking");
  await page.getByLabel("Mobile").first().fill("9555512345");
  await page.getByLabel("Time").fill("23:30");
  await page.getByTestId("save-reservation").click();
  await expect(page.getByTestId("reservations")).toContainText("E2E Booking");
  await page.getByLabel(/^Name/).fill("E2E Walk-in");
  await page.getByLabel("Mobile").nth(1).fill("9555512346");
  await page.getByRole("button", { name: "Add to waitlist" }).click();
  await expect(page.getByTestId("waitlist")).toContainText("E2E Walk-in");
});

test("owner: settings save, day close page, audit log, QR stickers", async ({ page }) => {
  await login(page, "owner");
  await page.goto("/settings?tab=billing");
  await expect(page.getByText(/CCPA guidelines/)).toBeVisible();
  await page.getByTestId("save-settings").click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await page.goto("/day-close");
  await expect(page.getByRole("heading", { name: "Z-report" })).toBeVisible();
  await expect(page.getByText("Expected in drawer")).toBeVisible();
  await page.goto("/audit");
  await expect(page.getByTestId("audit-table")).toContainText("settings.update");
  await page.goto("/settings?tab=floor");
  await page.getByRole("link", { name: "Print table QR stickers" }).first().click();
  await expect(page.getByTestId("qr-sticker").first()).toBeVisible();
});

test("staff can clock in once", async ({ page }) => {
  await login(page, "inventory");
  await page.goto("/clock");
  const btn = page.getByTestId("clock-in");
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await expect(page.getByText(/Clocked in/).first()).toBeVisible();
  }
  await expect(page.getByTestId("clock-in")).toHaveCount(0);
});
