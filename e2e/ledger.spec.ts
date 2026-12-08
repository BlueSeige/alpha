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
  fund(email, "REAL", "BTC", "0.1");

  // The stub feed moves BTC by up to 0.2% around 50,000 and the pages refresh it, so check the arithmetic within that band.
  const usd = (text: string | null) => Number((text ?? "").match(/\$([\d,]+\.\d+)/)?.[1].replace(/,/g, ""));
  const expectedNear = async (locator: ReturnType<typeof page.getByTestId>) => {
    const price = Number(execSync(`docker exec primestone-db psql -U primestone -d primestone -tA -c "SELECT \\"priceUsd\\" FROM \\"Asset\\" WHERE symbol = 'BTC'"`, { encoding: "utf8" }).trim());
    expect(Math.abs(usd(await locator.textContent()) - (1000 + 0.1 * price))).toBeLessThan(30);
  };

  await page.reload();
  await switcher.click();
  await expect(page.getByTestId("mode-REAL")).toContainText("$5,");
  await expectedNear(page.getByTestId("mode-REAL"));
  await expect(page.getByTestId("mode-DEMO")).toContainText("$0.00");
  await expect(page.getByTestId("mode-REAL")).not.toContainText("00a3");

  await page.getByTestId("mode-REAL").click();
  await expect(page.getByTestId("active-mode")).toHaveText("REAL");
  await expect(switcher).toContainText("$5,");
  await expectedNear(switcher);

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
