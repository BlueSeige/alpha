import { expect, test } from "@playwright/test";
import { register } from "./helpers";

test("new users start in DEMO, can switch to REAL, and the choice survives a reload", async ({ page }) => {
  await register(page);
  const active = page.getByTestId("active-mode");
  await expect(active).toHaveText("DEMO");

  await page.getByTestId("account-switcher").click();
  await expect(page.getByTestId("mode-REAL")).toContainText("Real account");
  await expect(page.getByTestId("mode-DEMO")).toContainText("Demo account");
  await page.getByTestId("mode-REAL").click();
  await expect(active).toHaveText("REAL");

  await page.reload();
  await expect(active).toHaveText("REAL");
  await expect(page.getByTestId("account-switcher")).toContainText("$0.00");
});

// Review focus 5
test("a tampered mode cookie falls back to DEMO", async ({ page, context }) => {
  await register(page);
  for (const value of ["garbage", "real", "ADMIN"]) {
    await context.addCookies([{ name: "ps_mode", value, url: "http://localhost:3000" }]);
    await page.reload();
    await expect(page.getByTestId("active-mode")).toHaveText("DEMO");
  }
});
