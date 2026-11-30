import { expect, test } from "@playwright/test";
import { addByCode, login } from "./helpers";

test("cashier: dine-in on POS → KOT → bill with GST → split payment settle → printed bill", async ({ page }) => {
  await login(page, "cashier");
  const free = page.locator('[data-testid^="pos-table-"]').filter({ hasText: /^.{1,4}(free|cleaning)$/ }).first();
  const tableName = (await free.locator("span").first().textContent())!.trim();
  await free.click();
  await expect(page).toHaveURL(/\/pos\?order=/);
  await expect(page.getByTestId("order-title")).toContainText(`Table ${tableName}`);
  await addByCode(page, "BR04"); // Butter Naan ₹55
  await addByCode(page, "BR04");
  await addByCode(page, "MV07"); // Dal Makhani: portion dialog (Full ₹279)
  await expect(page.getByTestId("cart-line")).toHaveCount(2);
  await expect(page.getByTestId("running-total")).toHaveText("₹389");
  await page.getByTestId("send-kot").click();
  await expect(page.getByText(/KOT #\d+/).first()).toBeVisible();
  await expect(page.getByTestId("order-items")).toContainText(/sent/i);
  await page.getByTestId("print-bill").click();
  const card = page.getByTestId("bill-card");
  await expect(card).toContainText("CGST @ 2.50%");
  await expect(card).toContainText("₹9.73");
  await expect(card).toContainText("₹408.00"); // 389 + 19.45 GST, rounded
  await expect(page.getByTestId("bill-number")).toContainText(/SWN\/\d{2}-\d{2}\/\d{5}/);
  // Discount above the cashier's 10% limit is refused.
  await card.getByLabel("Discount value").fill("15");
  await card.getByTestId("apply-discount").click();
  await expect(page.getByText(/need a manager/)).toBeVisible();
  // Split payment: cash 200 + UPI rest.
  await card.getByTestId("pay-cash").click();
  await card.getByLabel("Amount").first().fill("200");
  await card.getByRole("button", { name: "Split payment" }).click();
  await card.getByLabel("Payment mode").nth(1).selectOption("upi");
  await card.getByTestId("settle").click();
  await expect(card).toContainText(/settled/i);
  await expect(card).toContainText("Cash ₹200");
  const [popup] = await Promise.all([page.waitForEvent("popup"), card.getByTestId("print-bill-link").click()]);
  await expect(popup.getByTestId("printed-bill")).toContainText("FSSAI Lic. No.");
  await expect(popup.getByTestId("printed-bill")).toContainText("GSTIN");
  await expect(popup.getByTestId("printed-bill")).toContainText("Four Hundred Eight Rupees Only");
  // Guest e-bill (WhatsApp link) opens without login and takes one feedback.
  const ebill = await card.getByTestId("ebill-link").getAttribute("data-ebill");
  const guest = await page.context().browser()!.newPage();
  await guest.goto(new URL(ebill!).pathname);
  await expect(guest.getByTestId("printed-bill")).toContainText("Four Hundred Eight Rupees Only");
  await guest.getByRole("radio", { name: "4 stars" }).click();
  await guest.getByLabel("Comments").fill("E2E: tasty dal, quick service");
  await guest.getByTestId("feedback-send").click();
  await expect(guest.getByTestId("feedback-done")).toBeVisible();
  await guest.close();
});

test("cashier: takeaway order with packing charge", async ({ page }) => {
  await login(page, "cashier");
  await page.getByTestId("new-takeaway").click();
  await page.getByLabel("Customer name").fill("E2E Takeaway");
  await page.getByTestId("create-counter-order").click();
  await expect(page.getByTestId("order-title")).toContainText("Takeaway");
  await addByCode(page, "CM01"); // Veg Hakka Noodles ₹199, packing ₹10
  await page.getByTestId("send-kot").click();
  await expect(page.getByTestId("order-items")).toContainText(/sent/i);
  await page.getByTestId("print-bill").click();
  await expect(page.getByTestId("bill-card")).toContainText("Packing");
  await page.getByTestId("pay-upi").click();
  await page.getByTestId("settle").click();
  await expect(page.getByTestId("bill-card")).toContainText(/settled/i);
});

test("kitchen: KDS shows the ticket and bumps it to ready", async ({ page, browser }) => {
  // A cashier sends a fresh ticket first.
  const cashier = await browser.newPage();
  await login(cashier, "cashier");
  await cashier.getByTestId("new-takeaway").click();
  await cashier.getByTestId("create-counter-order").click();
  await addByCode(cashier, "SI02"); // Masala Dosa → South station
  await cashier.getByTestId("send-kot").click();
  const kotText = await cashier.getByText(/KOT #\d+ · south/).first().textContent();
  const kotNo = kotText!.match(/KOT #(\d+)/)![1];
  await cashier.close();

  await login(page, "kitchen");
  const ticket = page.locator(`[data-testid="kds-ticket"][data-kot="${kotNo}"]`);
  await expect(ticket).toBeVisible({ timeout: 20_000 });
  await expect(ticket).toContainText("Masala Dosa");
  await ticket.getByTestId("kds-bump").click();
  await expect(ticket.getByTestId("kds-bump")).toHaveText(/Ready/, { timeout: 15_000 });
  await ticket.getByTestId("kds-bump").click();
  await expect(ticket).toHaveCount(0, { timeout: 15_000 });
});

test("online: simulated Swiggy order → accept within the timer → food ready → handed over", async ({ page }) => {
  await login(page, "cashier");
  await page.goto("/online");
  await page.getByTestId("simulate-swiggy").click();
  const col = page.getByTestId("agg-col-new");
  const card = col.getByTestId("agg-order").first();
  await expect(card).toBeVisible();
  await expect(card.getByTestId("accept-timer")).toContainText(/Auto-reject in [34]:/);
  await card.getByTestId("accept-agg").click();
  const prep = page.getByTestId("agg-col-kitchen").getByTestId("agg-order").first();
  await expect(prep).toBeVisible();
  await prep.getByTestId("agg-ready").click();
  const ready = page.getByTestId("agg-col-ready").getByTestId("agg-order").first();
  await expect(ready).toContainText("(rider)");
  await ready.getByTestId("agg-picked").click();
  await expect(page.getByTestId("agg-col-done")).toContainText(/picked up/i);
});

test("manager: discount above cashier limit, reopen and void are allowed", async ({ page }) => {
  await login(page, "manager");
  await page.goto("/pos");
  const free = page.locator('[data-testid^="pos-table-"]').filter({ hasText: /^.{1,4}(free|cleaning)$/ }).first();
  await free.click();
  await expect(page).toHaveURL(/\/pos\?order=/);
  await addByCode(page, "TN01"); // Chicken Tikka ₹329
  await page.getByTestId("send-kot").click();
  await expect(page.getByTestId("order-items")).toContainText(/sent/i);
  await page.getByTestId("print-bill").click();
  const card = page.getByTestId("bill-card");
  await card.getByLabel("Discount value").fill("20");
  await card.getByLabel("Discount reason").selectOption("Owner's guest");
  await card.getByTestId("apply-discount").click();
  await expect(card).toContainText("Discount (Owner's guest)");
  await expect(card).toContainText("-₹65.80");
  await card.getByRole("button", { name: /Void/ }).click();
  await page.getByRole("radio", { name: "Wrong bill" }).click();
  await page.getByTestId("reason-confirm").click();
  await expect(card).toContainText("Void: Wrong bill");
});
