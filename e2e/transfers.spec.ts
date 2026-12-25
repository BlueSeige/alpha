import { execSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN, login, register, toast } from "./helpers";

// Each test drives two signed-in browsers through slow dev-server pages and server actions.
test.describe.configure({ timeout: 180_000 });

// A valid 1x1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const ETH_ADDRESS = "0x" + "a".repeat(40);
const BTC_ADDRESS = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
// The dev database survives between runs, so every run gets its own withdrawal codes; a fixed code would collide on a re-run.
const run = Date.now().toString(36).toUpperCase();

async function adminPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/dashboard$/);
  return page;
}

function fund(email: string, asset: string, amount: string) {
  execSync(`pnpm ledger:credit --email ${email} --mode REAL --asset ${asset} --amount ${amount} --reason "e2e funding"`, { stdio: "pipe" });
}

async function useRealAccount(page: Page) {
  await page.getByTestId("account-switcher").click();
  await page.getByTestId("mode-REAL").click();
  await expect(page.getByTestId("active-mode")).toHaveText("REAL");
}

async function setAddress(admin: Page, slotId: string, label: string, address: string) {
  await admin.goto("/manage/wallets?mode=REAL");
  const slot = admin.getByTestId(slotId);
  await slot.getByLabel(label).fill(address);
  const enabled = slot.getByRole("checkbox", { name: "Enabled" });
  if (!(await enabled.isChecked())) await enabled.check();
  await slot.getByRole("button", { name: "Save address" }).click();
  await expect(toast(admin)).toContainText("Address saved");
}

/** The waiting row of a user, found by their unique e-mail address. */
const queueRow = (admin: Page, email: string) => admin.getByTestId("queue-pending").getByTestId(/^queue-row-/).filter({ hasText: email });
/** A decision moves the row from the waiting list to the decided list, which unmounts its dialog, so assert on the move. */
async function expectDecided(admin: Page, email: string, status: string) {
  await expect(queueRow(admin, email)).toHaveCount(0);
  await expect(admin.getByTestId("queue-decided").getByTestId(/^queue-row-/).filter({ hasText: email }).first()).toContainText(status);
}

/** Prepares a withdrawal code in the admin console, which every withdrawal request must carry. */
async function prepareWithdrawCode(admin: Page, code: string) {
  await admin.goto("/manage/withdrawals");
  await admin.getByLabel("Code", { exact: true }).fill(code);
  await admin.getByRole("button", { name: "Create code" }).click();
  await expect(toast(admin)).toContainText("created");
}

async function requestBankWithdrawal(page: Page, amount: string, code: string) {
  await page.goto("/withdraw");
  await page.getByRole("button", { name: "Withdraw now" }).click();
  const dialog = page.getByTestId("withdraw-dialog");
  await dialog.getByRole("button", { name: "Bank Transfer" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Bank details").fill("Account 12345678, Test Bank, SWIFT TESTGB2L");
  await dialog.getByLabel("Amount").fill(amount);
  await dialog.getByLabel("Withdrawal code").fill(code);
  await dialog.getByRole("button", { name: "Request withdrawal" }).click();
  await expect(dialog.getByText("Withdrawal requested. The funds are locked until it is reviewed.")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
}

test("a deposit needs the address copied, carries a proof, and is credited when an admin confirms what arrived", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await setAddress(admin, "slot-ETH-ERC20", "ETH Erc20 address", ETH_ADDRESS);
  await setAddress(admin, "slot-BTC-BITCOIN", "BTC Bitcoin address", BTC_ADDRESS);
  await useRealAccount(page);

  await page.goto("/deposit");
  await page.getByRole("button", { name: "Deposit now" }).click();
  const dialog = page.getByTestId("deposit-dialog");
  await dialog.getByRole("button", { name: "Crypto", exact: true }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Token").selectOption("ETH");
  await expect(dialog.getByTestId("copy-value")).toHaveText(ETH_ADDRESS);

  // Continue stays disabled until the address has been copied, and locks again when the selection changes to something not yet copied.
  const next = dialog.getByRole("button", { name: "Continue" });
  await expect(next).toBeDisabled();
  await dialog.getByRole("button", { name: "Copy ETH deposit address" }).click();
  await expect(next).toBeEnabled();
  await dialog.getByLabel("Token").selectOption("");
  await expect(next).toBeDisabled();
  await dialog.getByLabel("Token").selectOption("BTC");
  await expect(dialog.getByTestId("copy-value")).toHaveText(BTC_ADDRESS);
  await expect(next).toBeDisabled();
  await dialog.getByRole("button", { name: "Copy BTC deposit address" }).click();
  await expect(next).toBeEnabled();
  await dialog.getByLabel("Token").selectOption("ETH");
  await expect(dialog.getByTestId("copy-value")).toHaveText(ETH_ADDRESS);
  await expect(next).toBeDisabled();
  await dialog.getByRole("button", { name: "Copy ETH deposit address" }).click();
  await next.click();

  // The submit button needs an amount and a proof.
  const submit = dialog.getByRole("button", { name: "I have made this deposit" });
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("Amount").fill("0.1");
  await expect(submit).toBeDisabled();
  await dialog.locator('input[type="file"]').setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: PNG });
  await expect(dialog.getByTestId("deposit-total")).not.toHaveText("$0.00");
  await submit.click();
  await expect(dialog.getByText("Deposit submitted. We will notify you when it is confirmed.")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await page.goto("/deposit");
  await expect(page.getByTestId("deposits-table").locator("tbody tr").first()).toContainText("Pending");

  // The admin sees it, opens the proof, and confirms a different amount than claimed.
  await admin.goto("/manage/payments");
  const row = queueRow(admin, email);
  await expect(row).toContainText(ETH_ADDRESS);
  const id = ((await row.getAttribute("data-testid")) ?? "").replace("queue-row-", "");
  const userHref = (await row.getByRole("link", { name: "Ada Lovelace" }).getAttribute("href")) ?? "";
  await row.getByRole("button", { name: "Confirm", exact: true }).click();
  await admin.getByLabel("Amount received").fill("0.12");
  await admin.getByRole("button", { name: "Confirm deposit" }).click();
  await expectDecided(admin, email, "Completed");

  // The balance holds exactly what the admin confirmed; the deposit shows as completed.
  await page.goto("/assets");
  await expect(page.getByTestId("holding-ETH")).toHaveText("0.12 ETH");
  await page.goto("/deposit");
  await expect(page.getByTestId("deposits-table").locator("tbody tr").first()).toContainText("Completed");

  // The proof is private: the owner and an admin can read it, nobody else.
  const own = await page.request.get(`/api/transfers/${id}/proof`);
  expect(own.status()).toBe(200);
  expect(own.headers()["content-type"]).toBe("image/png");
  expect((await admin.request.get(`/api/transfers/${id}/proof`)).status()).toBe(200);
  const stranger = await (await browser.newContext()).newPage();
  await register(stranger);
  expect((await stranger.request.get(`/api/transfers/${id}/proof`)).status()).toBe(404);
  const anonymous = await (await browser.newContext()).request.get(`/api/transfers/${id}/proof`, { maxRedirects: 0 });
  expect([307, 401]).toContain(anonymous.status());

  // The admin's read-only view of the user shows the deposit and offers no way to make one.
  await admin.goto(`/view/${userHref.split("/").pop()}/deposit`);
  await expect(admin.getByTestId("view-banner")).toBeVisible();
  await expect(admin.getByTestId("deposits-table")).toContainText("Completed");
  await expect(admin.getByRole("button", { name: "Deposit now" })).toHaveCount(0);
});

test("an oversize proof is explained inline, nothing is submitted, and the dialog stays open", async ({ page, browser }) => {
  await register(page);
  const admin = await adminPage(browser);
  await setAddress(admin, "slot-ETH-ERC20", "ETH Erc20 address", ETH_ADDRESS);
  await useRealAccount(page);

  await page.goto("/deposit");
  await page.getByRole("button", { name: "Deposit now" }).click();
  const dialog = page.getByTestId("deposit-dialog");
  await dialog.getByRole("button", { name: "Crypto", exact: true }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Token").selectOption("ETH");
  await dialog.getByRole("button", { name: "Copy ETH deposit address" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();

  const submit = dialog.getByRole("button", { name: "I have made this deposit" });
  const proof = dialog.locator('input[type="file"]');
  await dialog.getByLabel("Amount").fill("0.1");
  // One byte over the 4 MB limit.
  await proof.setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(4 * 1024 * 1024 + 1) });
  await expect(dialog.getByRole("alert")).toHaveText("That file is too large. Upload a PNG, JPEG, WebP or PDF up to 4 MB.");
  await expect(submit).toBeDisabled();
  await expect(dialog).toBeVisible();
  expect(await proof.evaluate((input: HTMLInputElement) => input.files?.length)).toBe(0);

  // A wrong type is explained too; a good file then clears the message and enables the submit.
  await proof.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(dialog.getByRole("alert")).toContainText("That file type is not accepted.");
  await expect(submit).toBeDisabled();
  await proof.setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: PNG });
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(submit).toBeEnabled();
});

test("a withdrawal locks the funds, an approval removes them, and a decline gives them back with the reason", async ({ page, browser }) => {
  const { email } = await register(page);
  fund(email, "USD", "500");
  const admin = await adminPage(browser);
  await useRealAccount(page);

  await prepareWithdrawCode(admin, `WD1-${run}`);
  await requestBankWithdrawal(page, "100", `WD1-${run}`);
  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("500 USD");
  await expect(page.getByTestId("asset-USD")).toContainText("100 locked");

  await admin.goto("/manage/withdrawals");
  await expect(queueRow(admin, email)).toContainText("Account 12345678, Test Bank");
  await queueRow(admin, email).getByRole("button", { name: "Approve", exact: true }).click();
  await admin.getByRole("button", { name: "Approve withdrawal" }).click();
  await expectDecided(admin, email, "Completed");
  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("400 USD");
  await expect(page.getByTestId("asset-USD")).not.toContainText("locked");
  await expect(page.getByTestId("activity-list")).toContainText("Withdrawal");

  await prepareWithdrawCode(admin, `WD2-${run}`);
  await requestBankWithdrawal(page, "50", `WD2-${run}`);
  await admin.goto("/manage/withdrawals");
  await queueRow(admin, email).getByRole("button", { name: "Decline", exact: true }).click();
  await admin.getByLabel("Reason").fill("details incomplete");
  await admin.getByRole("button", { name: "Decline withdrawal" }).click();
  await expectDecided(admin, email, "Declined");

  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("400 USD");
  await expect(page.getByTestId("asset-USD")).not.toContainText("locked");
  await page.goto("/withdraw");
  await expect(page.getByTestId("withdrawals-table")).toContainText("Declined");
  await expect(page.getByTestId("withdrawals-table")).toContainText("details incomplete");

  // The hide toggle masks the total.
  await page.goto("/assets");
  await page.getByRole("button", { name: "Hide balance" }).click();
  await expect(page.getByTestId("assets-total")).toContainText("*");
});

test("a withdrawal lock refuses the request with its reason and locks nothing", async ({ page, browser }) => {
  const { email } = await register(page);
  fund(email, "USD", "200");
  const admin = await adminPage(browser);
  await admin.goto(`/manage/users?q=${encodeURIComponent(email)}`);
  await admin.getByRole("link", { name: "Ada Lovelace" }).first().click();
  await admin.getByRole("navigation", { name: "User sections" }).getByRole("link", { name: "Actions", exact: true }).click();
  await admin.getByRole("button", { name: "Lock withdrawals" }).click();
  await admin.getByLabel("Reason").fill("source of funds review");
  await admin.getByRole("button", { name: "Lock withdrawals" }).last().click();
  await admin.getByRole("button", { name: "Confirm" }).click();
  await expect(toast(admin)).toContainText("Restriction applied");

  await useRealAccount(page);
  await page.goto("/withdraw");
  await expect(page.getByTestId("restriction-banner")).toContainText("source of funds review");
  await page.getByRole("button", { name: "Withdraw now" }).click();
  const dialog = page.getByTestId("withdraw-dialog");
  await dialog.getByRole("button", { name: "Bank Transfer" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Bank details").fill("Account 12345678, Test Bank, SWIFT TESTGB2L");
  await dialog.getByLabel("Amount").fill("50");
  await dialog.getByLabel("Withdrawal code").fill(`LOCK-${run}`);
  await dialog.getByRole("button", { name: "Request withdrawal" }).click();
  await expect(dialog.locator("p[role='alert']")).toContainText("Withdrawals are locked: source of funds review");
  // The refused request created nothing: the funded balance is untouched and unlocked, and the history is empty.
  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("200 USD");
  await expect(page.getByTestId("asset-USD")).not.toContainText("locked");
  await page.goto("/withdraw");
  await expect(page.getByTestId("withdrawals-table")).toBeVisible();
  await expect(page.getByTestId("withdrawals-table").locator("tbody tr")).toHaveCount(0);
  await expect(page.getByText("You have not made any withdrawals yet")).toBeVisible();
});

test("the dashboard's Move money menu leads to Deposit, Withdraw and Trade, and the demo account cannot deposit", async ({ page }) => {
  await register(page);
  await page.getByRole("button", { name: "Move money" }).click();
  await expect(page.getByRole("menuitem", { name: "Withdraw" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Trade" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Deposit" }).click();
  await expect(page).toHaveURL(/\/deposit$/);
  // A new user is on the demo account: the button is disabled with the reason.
  await expect(page.getByRole("button", { name: "Deposit now" })).toBeDisabled();
  await expect(page.getByText("Switch to your real account to make a deposit.")).toBeVisible();
});
