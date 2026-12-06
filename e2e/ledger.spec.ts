import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { register } from "./helpers";

function fund(email: string, mode: "REAL" | "DEMO", asset: string, amount: string) {
  execSync(`pnpm ledger:credit --email ${email} --mode ${mode} --asset ${asset} --amount ${amount} --reason "e2e funding"`, {
    stdio: "pipe",
  });
}

test("a funded REAL account shows its USD value in the header and DEMO stays at zero", async ({ page }) => {
  // A GBP user: the ledger is valued in USD, so the header must show $ and never £.
  const { email } = await register(page, { currency: "GBP" });

  const switcher = page.getByTestId("account-switcher");
  await expect(page.getByTestId("active-mode")).toHaveText("DEMO");
  await expect(switcher).toContainText("$0.00");

  fund(email, "REAL", "USD", "1000");
  fund(email, "REAL", "BTC", "0.1"); // 0.1 BTC at the seeded 45,262.209 = $4,526.2209

  await page.reload();
  await switcher.click();
  await expect(page.getByTestId("mode-REAL")).toContainText("$5,526.2209");
  await expect(page.getByTestId("mode-DEMO")).toContainText("$0.00");
  await expect(page.getByTestId("mode-REAL")).not.toContainText("£");

  await page.getByTestId("mode-REAL").click();
  await expect(page.getByTestId("active-mode")).toHaveText("REAL");
  await expect(switcher).toContainText("$5,526.2209");

  await page.screenshot({ path: "test-results/ledger-header-real.png" });
});

test("a new user has both accounts and the sign-up still works end to end", async ({ page }) => {
  const { email } = await register(page);
  // The CLI creates missing accounts too, so prove the hook did it: the accounts exist before any funding.
  const out = execSync(
    `docker exec primestone-db psql -U primestone -d primestone -tA -c "SELECT count(*) FROM \\"TradingAccount\\" t JOIN \\"user\\" u ON u.id = t.\\"userId\\" WHERE u.email = '${email}'"`,
  )
    .toString()
    .trim();
  expect(out).toBe("2");
});
