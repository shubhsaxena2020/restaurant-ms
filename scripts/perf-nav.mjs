/** Usage: node scripts/perf-nav.mjs <base-url>. Logs in as the demo owner and times page loads (2 rounds). */
import { chromium } from "@playwright/test";
const base = process.argv[2];
const b = await chromium.launch();
const p = await b.newPage();
await p.goto(base + "/login");
await p.getByLabel("Email or mobile number").fill("owner@kesar.demo");
await p.getByLabel("Password").fill("Owner@2026");
await p.getByRole("button", { name: "Sign in" }).click();
await p.waitForURL(/dashboard/, { timeout: 60000 });
const out = [];
for (const round of [1, 2]) for (const path of ["/dashboard", "/pos", "/floor", "/orders", "/kds", "/online", "/menu", "/inventory", "/reports", "/ai"]) {
  const t = Date.now();
  const r = await p.goto(base + path, { waitUntil: "domcontentloaded", timeout: 60000 });
  out.push(`${round} ${path} ${r.status()} ${Date.now() - t}ms`);
}
console.log(out.join("\n"));
await b.close();
