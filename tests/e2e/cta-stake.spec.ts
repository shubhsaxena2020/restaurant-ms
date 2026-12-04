import { expect, test } from "@playwright/test";
import { login, type Who } from "./helpers";

for (const who of ["owner", "manager", "cashier"] as Who[]) {
  test(`dashboard primary CTA shows its real stake on hover and focus (${who})`, async ({ page }) => {
    await login(page, who);
    await page.goto("/dashboard");
    const cta = page.getByTestId("primary-cta");
    const stake = page.getByTestId("primary-cta-stake");
    // label unchanged at rest; stake hidden; accessible name is just the visible label
    await expect(cta).toHaveText("New order");
    await expect(stake).toBeHidden();
    await expect(page.getByRole("link", { name: "New order", exact: true }).first()).toBeVisible();
    // the number is the real free/total table count from the floor board
    await cta.hover();
    await expect(stake).toBeVisible();
    await expect(stake).toHaveText(/^New order · (\d+ of \d+ tables free|No free tables \(\d+ total\))$/);
    // independent count from the floor board: every table, and those whose status is "free"
    const text = (await stake.textContent())!;
    await page.goto("/floor");
    const tables = page.locator('[data-testid^="table-"][data-status]');
    await expect(tables.first()).toBeVisible();
    const total = await tables.count();
    const free = await page.locator('[data-testid^="table-"][data-status="free"]').count();
    expect(text).toBe(free === 0 ? `New order · No free tables (${total} total)` : `New order · ${free} of ${total} tables free`);
    await page.goto("/dashboard");
    await page.mouse.move(0, 0);
    await expect(stake).toBeHidden();
    await cta.focus();
    await expect(stake).toBeVisible();
    await expect(cta).toHaveAccessibleDescription(/tables/);
    // WCAG 1.4.13: Escape dismisses the tip without moving focus; it returns on the next focus
    await page.keyboard.press("Escape");
    await expect(stake).toBeHidden();
    await expect(cta).toBeFocused();
  });
}

test("mobile menu traps Tab and Shift+Tab inside the dialog", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "owner");
  await page.goto("/dashboard");
  const opener = page.getByRole("button", { name: "Open menu" });
  await opener.click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu).toBeVisible();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  }
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Shift+Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
});
