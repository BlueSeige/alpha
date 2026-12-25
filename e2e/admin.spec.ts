import { execSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN, PASSWORD, login, register, toast } from "./helpers";

// Each test drives two signed-in browsers through several slow page loads and server actions on the dev server.
// (Run e2e on the dev server: a production build rate-limits sign-in to 3 per 10 seconds per address.)
test.describe.configure({ timeout: 120_000 });

async function adminPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/dashboard$/);
  return page;
}

/** Opens a user in the console by searching for their unique email, then optionally a section. */
async function openUser(admin: Page, email: string, section = "") {
  await admin.goto(`/manage/users?q=${encodeURIComponent(email)}`);
  await admin.getByRole("link", { name: "Ada Lovelace" }).first().click();
  if (section) await admin.getByRole("navigation", { name: "User sections" }).getByRole("link", { name: section, exact: true }).click();
}

test("admin funds a user's real account and the user sees it in the header", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await openUser(admin, email, "Balances");
  await admin.getByLabel("Account type").selectOption("REAL");
  await admin.getByLabel("Asset").selectOption("USD");
  await admin.getByLabel("Action").selectOption("ADD");
  await admin.getByLabel("Amount", { exact: true }).fill("250");
  await admin.getByLabel("Reason").fill("welcome credit");
  await admin.getByRole("button", { name: "Apply" }).click();
  await expect(toast(admin)).toContainText("Balance updated");
  await expect(admin.getByTestId("total-balance")).toHaveText("$250.00");
  await expect(admin.getByTestId("history")).toContainText("Admin credit or debit");

  await page.reload();
  await page.getByTestId("account-switcher").click();
  await expect(page.getByTestId("mode-REAL")).toContainText("$250.00");

  // removing more than the balance is refused with a clear message and changes nothing
  await admin.getByLabel("Action").selectOption("REMOVE");
  await admin.getByLabel("Amount", { exact: true }).fill("999");
  await admin.getByLabel("Reason").fill("too much");
  await admin.getByRole("button", { name: "Apply" }).click();
  await expect(admin.locator("p[role='alert']").first()).toHaveText("Insufficient available USD balance");
  await expect(admin.getByTestId("total-balance")).toHaveText("$250.00");
});

test("suspending a user signs them out, blocks sign-in with the reason, and unsuspending restores access", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await openUser(admin, email, "Actions");
  await admin.getByRole("button", { name: "Suspend user" }).click();
  await admin.getByLabel("Reason").fill("chargeback dispute");
  await admin.getByRole("button", { name: "Suspend user" }).last().click();
  await admin.getByRole("button", { name: "Confirm" }).click();
  await expect(toast(admin)).toContainText("Restriction applied");

  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await login(page, email, PASSWORD);
  await expect(page.locator("p[role='alert']")).toContainText("suspended: chargeback dispute");

  await admin.reload();
  await admin.getByRole("button", { name: "Unsuspend user" }).click();
  await admin.getByLabel("Reason").fill("resolved");
  await admin.getByRole("button", { name: "Unsuspend user" }).last().click();
  await expect(toast(admin)).toContainText("Restriction lifted");
  await login(page, email, PASSWORD);
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("a withdrawal lock shows its reason to the user on the Withdraw page", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await openUser(admin, email, "Actions");
  await admin.getByRole("button", { name: "Lock withdrawals" }).click();
  await admin.getByLabel("Reason").fill("source of funds review");
  await admin.getByRole("button", { name: "Lock withdrawals" }).last().click();
  await admin.getByRole("button", { name: "Confirm" }).click();
  await expect(toast(admin)).toContainText("Restriction applied");
  await page.goto("/withdraw");
  await expect(page.getByTestId("restriction-banner")).toContainText("source of funds review");
});

test("a pop-up appears once, a notification stays in the list", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await openUser(admin, email, "Actions");
  await admin.getByRole("button", { name: "Send pop-up message" }).click();
  await admin.getByLabel("Title").fill("Welcome");
  await admin.getByLabel("Message", { exact: true }).fill("Your account is ready");
  await admin.getByRole("button", { name: "Send pop-up" }).last().click();
  await expect(toast(admin)).toContainText("Pop-up sent");

  await page.reload();
  await expect(page.getByTestId("popup")).toContainText("Your account is ready");
  // The dialog closes at once; wait for the server to record that it was shown before reloading.
  const dismissed = page.waitForResponse((r) => r.request().method() === "POST");
  await page.getByRole("button", { name: "OK" }).click();
  await dismissed;
  await page.reload();
  await expect(page.getByTestId("popup")).toHaveCount(0);

  await page.goto("/notifications");
  await expect(page.getByTestId("notifications-list")).toContainText("Welcome");
});

test("a global deposit address shows for the user; an override wins; removing it restores the global one", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  const global = "0x" + "c".repeat(40);
  const own = "0x" + "d".repeat(40);

  await admin.goto("/manage/wallets?mode=REAL");
  const slot = admin.getByTestId("slot-ETH-ERC20");
  await slot.getByLabel("ETH Erc20 address").fill(global);
  await slot.getByRole("button", { name: "Save address" }).click();
  await expect(toast(admin)).toContainText("Address saved");

  await openUser(admin, email, "Wallets");
  const userSlot = admin.getByTestId("slot-ETH-ERC20");
  await expect(userSlot.getByLabel("ETH Erc20 address")).toHaveValue(global);
  await userSlot.getByLabel("ETH Erc20 address").fill(own);
  await userSlot.getByRole("button", { name: "Save address" }).click();
  await expect(toast(admin)).toContainText("Address saved");
  await admin.reload();
  await expect(admin.getByTestId("slot-ETH-ERC20").getByLabel("ETH Erc20 address")).toHaveValue(own);
  const row = admin.getByTestId("slot-ETH-ERC20");
  await row.getByRole("button", { name: "Remove override" }).click();
  await expect(row).toContainText("Using the global address"); // shown once the action has finished and the page refreshed
  await admin.reload();
  await expect(admin.getByTestId("slot-ETH-ERC20").getByLabel("ETH Erc20 address")).toHaveValue(global);
});

test("the audit log lists admin actions, and a normal user cannot reach the console or the view", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await openUser(admin, email, "Balances");
  await admin.getByLabel("Amount", { exact: true }).fill("5");
  await admin.getByLabel("Reason").fill("audit check");
  await admin.getByRole("button", { name: "Apply" }).click();
  await expect(toast(admin)).toContainText("Balance updated");
  await admin.goto("/manage/audit?action=balance.credit");
  await expect(admin.getByTestId("audit-table")).toContainText("balance.credit");

  expect((await page.goto("/manage/audit"))?.status()).toBe(403);
  expect((await page.goto("/manage/users"))?.status()).toBe(403);
  expect((await page.goto("/view/any-id/dashboard"))?.status()).toBe(403);
});

test("view as user shows the user's balance, read-only, and is audited", async ({ page, browser }) => {
  const { email } = await register(page);
  execSync(`pnpm ledger:credit --email ${email} --mode REAL --asset USD --amount 75 --reason "e2e view"`, { stdio: "pipe" });
  const admin = await adminPage(browser);
  await openUser(admin, email, "Actions");
  await admin.getByRole("link", { name: "View as user (read-only)" }).click();
  await expect(admin).toHaveURL(/\/view\/.+\/dashboard$/);
  await expect(admin.getByTestId("view-banner")).toContainText("Viewing as Ada Lovelace (read-only)");
  await expect(admin.getByTestId("view-real")).toContainText("$75.00");
  await expect(admin.locator("form")).toHaveCount(0);
  await expect(admin.getByTestId("account-switcher")).toHaveCount(0);

  // On a phone the sidebar is hidden, so the hamburger drawer carries the navigation instead.
  await admin.setViewportSize({ width: 390, height: 844 });
  await admin.getByRole("button", { name: "Open menu" }).click();
  const sheet = admin.getByRole("dialog");
  await expect(sheet.getByTestId("view-mobile-title")).toContainText("Viewing as Ada Lovelace (read-only)");
  await sheet.getByRole("link", { name: "Assets" }).click();
  await expect(admin).toHaveURL(/\/view\/.+\/assets$/);

  await admin.goto("/manage/audit?action=view_as_user.start");
  await expect(admin.getByTestId("audit-table")).toContainText("view_as_user.start");
});
