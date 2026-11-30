import { expect, test } from "@playwright/test";
import { login, USERS, type Who } from "./helpers";

test("health endpoint reports a real Postgres", async ({ request }) => {
  const r = await request.get("/api/health");
  expect(r.ok()).toBeTruthy();
  expect((await r.json()).db).toBe("postgres");
});

test("signed-out users are sent to login; wrong password is refused", async ({ page }) => {
  await page.goto("/reports");
  await expect(page).toHaveURL(/\/login\?next=%2Freports/);
  await page.getByLabel("Email or mobile number").fill("owner@kesar.demo");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Wrong email/mobile or password" })).toBeVisible();
});

for (const who of ["owner", "manager", "captain", "cashier", "kitchen", "inventory", "captainPhone"] as Who[]) {
  test(`login as ${who} lands on the right home`, async ({ page }) => {
    await login(page, who);
    await expect(page).toHaveURL(USERS[who].home);
  });
}

const FORBIDDEN: [Who, string[]][] = [
  ["captain", ["/reports", "/settings", "/pos", "/audit", "/inventory", "/ai", "/staff"]],
  ["cashier", ["/reports", "/settings", "/audit", "/staff", "/ai", "/menu"]],
  ["kitchen", ["/pos", "/reports", "/dashboard", "/customers", "/day-close"]],
  ["inventory", ["/pos", "/reports", "/day-close", "/customers"]],
  ["manager", ["/audit"]],
];

for (const [who, paths] of FORBIDDEN) {
  test(`${who} cannot open ${paths.join(", ")}`, async ({ page }) => {
    await login(page, who);
    for (const p of paths) {
      await page.goto(p);
      await expect(page.getByTestId("forbidden")).toBeVisible();
    }
  });
}

test("cashier sees no sales figures on the dashboard; kitchen API is closed to captains", async ({ page }) => {
  await login(page, "cashier");
  await page.goto("/dashboard");
  await expect(page.getByTestId("kpi-sales")).toHaveCount(0);
  await page.context().clearCookies();
  await login(page, "captain");
  const r = await page.request.get("/api/kds");
  expect(r.status()).toBe(401);
  const csv = await page.request.get("/api/reports/csv?r=daily&from=2026-01-01&to=2026-01-31");
  expect(csv.status()).toBe(403);
});

test("aggregator webhook rejects unsigned requests", async ({ request }) => {
  const r = await request.post("/api/aggregator/webhook", { data: { platform: "swiggy", externalId: "X1", outletCode: "SWN", items: [] } });
  expect(r.status()).toBe(401);
});

test("a tampered table QR code shows 404", async ({ page }) => {
  const r = await page.goto("/q/00000000-0000-0000-0000-000000000000.AAAAAAAAAAAAAAAAAAAAAA");
  expect(r?.status()).toBe(404);
});
