import { execSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN, login, register } from "./helpers";

// Run with `pnpm e2e:sim`: the server must have SIMULATION_MODE=true and PRICE_FEED=stub (that command starts one).
// Several tests drive two signed-in browsers through slow dev-server pages and server actions.
test.describe.configure({ timeout: 180_000 });

const NOTICE = "Student project: all prices, balances and results are simulated. No real money.";
const EXAMPLE = "Example details only. No real money moves.";
const ETH_ADDRESS = "0x" + "b".repeat(40);

/** Page errors and console errors (hydration, render, failed actions) fail the test that caused them. */
let pageProblems: string[] = [];
function watch(page: Page) {
  page.on("pageerror", (error) => pageProblems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource|tradingview/i.test(message.text())) pageProblems.push(`console: ${message.text()}`);
  });
}
test.beforeEach(({ page }) => {
  pageProblems = [];
  watch(page);
});
test.afterEach(() => {
  expect(pageProblems, "No page errors or console errors while the test ran").toEqual([]);
});

/** A TradingView request would mean the chart script loaded: in simulation mode it must never be asked for. */
function trackChartRequests(page: Page): string[] {
  const requests: string[] = [];
  page.context().route("https://s3.tradingview.com/**", (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  return requests;
}

async function expectSimulationServer(page: Page) {
  const response = await page.request.get("/login");
  expect(response.status()).toBe(200);
  await page.goto("/login");
  await expect(page.getByTestId("simulation-notice"), "Start the server with SIMULATION_MODE=true (pnpm e2e:sim starts one)").toBeVisible();
}

async function adminPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  watch(page);
  await login(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/dashboard$/);
  return page;
}

function fund(email: string, mode: "DEMO" | "REAL", asset: string, amount: string) {
  execSync(`pnpm ledger:credit --email ${email} --mode ${mode} --asset ${asset} --amount ${amount} --reason "e2e funding"`, { stdio: "pipe" });
}

async function useMode(page: Page, mode: "DEMO" | "REAL") {
  await page.getByTestId("account-switcher").click();
  await page.getByTestId(`mode-${mode}`).click();
  await expect(page.getByTestId("active-mode")).toHaveText(mode);
}

/** Submits the open dialog's form, going through its "press again to confirm" step when it has one. */
async function submitDialog(page: Page, label: string, confirm: boolean) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: label, exact: true }).click();
  if (confirm) await dialog.getByRole("button", { name: "Confirm", exact: true }).click();
}

/** Loads the market prices (the stub feed here) through the admin dialog. */
async function loadPrices(admin: Page) {
  await admin.goto("/manage/prices");
  await admin.getByRole("button", { name: "Load current market prices" }).click();
  await admin.getByRole("dialog").getByLabel("Reason").fill("e2e load");
  await submitDialog(admin, "Load prices", true);
  await expect(admin.getByRole("dialog").locator("p[role='status']")).toContainText("Loaded");
  await admin.keyboard.press("Escape");
}

/** Sets an instrument's price by hand. Returns the status message (it names any trades the price closed), or "" when the price was already that. */
async function setPrice(admin: Page, symbol: string, price: string): Promise<string> {
  await admin.goto("/manage/prices");
  if ((await admin.getByTestId(`price-row-${symbol}`).count()) === 0) await loadPrices(admin);
  await admin.getByTestId(`price-row-${symbol}`).getByRole("button", { name: "Set price" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Price").fill(price);
  await dialog.getByLabel("Reason").fill("e2e price");
  await submitDialog(admin, "Set price", true);
  const status = dialog.locator("p[role='status']");
  const unchanged = dialog.getByText("The price is unchanged");
  await expect(status.or(unchanged)).toBeVisible();
  // A leftover price from an earlier test is fine; nothing was written, so no trade closed.
  const message = (await unchanged.count()) > 0 ? "" : ((await status.textContent()) ?? "");
  if (message) expect(message).toContain(`${symbol} set to ${price} USD.`);
  await admin.keyboard.press("Escape");
  return message;
}

/** Opens a BTC Buy trade from the ticket, optionally with a take-profit, and returns its reference. */
async function placeTrade(page: Page, amount: string, takeProfit?: string): Promise<string> {
  await page.goto("/trade?symbol=BTC");
  const form = page.getByTestId("order-form");
  await expect(form.getByTestId("ticket-price")).not.toHaveText("—");
  await form.getByLabel("Amount (USD)").fill(amount);
  if (takeProfit) {
    await form.getByLabel("Use TP/SL").check();
    await form.getByLabel("Take profit").fill(takeProfit);
  }
  await form.getByRole("button", { name: "Buy BTC" }).click();
  await expect(form.locator("p[role='alert']")).toContainText(`The most you can lose is $${Number(amount).toFixed(2)}`);
  await form.getByRole("button", { name: "Confirm" }).click();
  const status = form.locator("p[role='status']");
  await expect(status).toContainText("Buy trade TRD-");
  const reference = ((await status.textContent()) ?? "").match(/TRD-[A-Z0-9]{8}/)?.[0];
  if (!reference) throw new Error("No trade reference in the confirmation");
  return reference;
}

const openRow = (admin: Page, ref: string) => admin.getByTestId("trades-open").getByTestId(/^trade-row-/).filter({ hasText: ref });

async function setAddress(admin: Page, slotId: string, label: string, address: string) {
  await admin.goto("/manage/wallets?mode=REAL");
  const slot = admin.getByTestId(slotId);
  await slot.getByLabel(label).fill(address);
  const enabled = slot.getByRole("checkbox", { name: "Enabled" });
  if (!(await enabled.isChecked())) await enabled.check();
  await slot.getByRole("button", { name: "Save address" }).click();
  await expect(slot.locator("p[role='status']")).toHaveText("Address saved");
}

test("the notice shows on login, user, admin and view-as pages", async ({ page, browser }) => {
  await expectSimulationServer(page);
  await expect(page.getByTestId("simulation-notice")).toHaveText(NOTICE);
  const { email } = await register(page);
  await expect(page.getByTestId("simulation-notice")).toHaveText(NOTICE);
  for (const path of ["/markets", "/trade", "/assets"]) {
    await page.goto(path);
    await expect(page.getByTestId("simulation-notice")).toHaveText(NOTICE);
  }

  const admin = await adminPage(browser);
  await admin.goto("/manage/trades");
  await expect(admin.getByTestId("simulation-notice")).toHaveText(NOTICE);
  // The Prices tab exists only in simulation mode.
  await expect(admin.getByRole("link", { name: "Prices" })).toBeVisible();
  await admin.goto(`/manage/users?q=${encodeURIComponent(email)}`);
  await admin.getByRole("link", { name: "Ada Lovelace" }).first().click();
  await expect(admin).toHaveURL(/\/manage\/users\/[^/]+$/);
  const userId = admin.url().split("/").pop() ?? "";
  await admin.goto(`/view/${userId}/trades`);
  await expect(admin.getByTestId("view-banner")).toBeVisible();
  await expect(admin.getByTestId("simulation-notice")).toHaveText(NOTICE);
});

test("deposit and withdraw show example details only", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await setAddress(admin, "slot-ETH-ERC20", "ETH Erc20 address", ETH_ADDRESS);
  fund(email, "REAL", "USD", "500");
  await useMode(page, "REAL");

  await page.goto("/deposit");
  await page.getByRole("button", { name: "Deposit now" }).click();
  const deposit = page.getByTestId("deposit-dialog");
  await deposit.getByRole("button", { name: "Crypto", exact: true }).click();
  await deposit.getByRole("button", { name: "Continue" }).click();
  await deposit.getByLabel("Token").selectOption("ETH");
  await expect(deposit.getByTestId("copy-value")).toHaveText(ETH_ADDRESS);
  await expect(deposit.getByTestId("example-details-notice")).toHaveText(EXAMPLE);
  await page.keyboard.press("Escape");

  await page.goto("/withdraw");
  await page.getByRole("button", { name: "Withdraw now" }).click();
  const withdraw = page.getByTestId("withdraw-dialog");
  await withdraw.getByRole("button", { name: "Bank Transfer" }).click();
  await withdraw.getByRole("button", { name: "Continue" }).click();
  await expect(withdraw.getByLabel("Bank details")).toBeVisible();
  await expect(withdraw.getByTestId("example-details-notice")).toHaveText(EXAMPLE);
});

test("admin loads market prices and sets BTC; the Trade page shows the simulated price and no chart", async ({ page, browser }) => {
  const { email } = await register(page);
  const chartRequests = trackChartRequests(page);
  fund(email, "DEMO", "USD", "1000");
  const admin = await adminPage(browser);
  await loadPrices(admin);
  await expect(admin.getByTestId("price-changes").locator("li").first()).toContainText("loaded from market");
  await expect(admin.getByTestId("price-row-BTC")).toBeVisible();
  await setPrice(admin, "BTC", "50000");
  await admin.goto("/manage/prices");
  await expect(admin.getByTestId("price-row-BTC")).toContainText("50000");

  await page.goto("/trade?symbol=BTC");
  await expect(page.getByTestId("simulated-price")).toHaveAttribute("data-symbol", "BTC");
  await expect(page.getByTestId("simulated-price-value")).toHaveText("$50,000.00");
  await expect(page.getByTestId("simulated-price")).toContainText("Simulated price set by the administrator");
  await expect(page.getByTestId("tv-chart")).toHaveCount(0);
  await expect(page.getByTestId("ticket-price")).toHaveText("$50,000.00");
  expect(chartRequests, "The TradingView script is never requested in simulation mode").toEqual([]);

  // A new price reaches the user's page by polling.
  await setPrice(admin, "BTC", "50500");
  await expect(page.getByTestId("simulated-price-value")).toHaveText("$50,500.00", { timeout: 60_000 });
  await setPrice(admin, "BTC", "50000");
  expect(chartRequests).toEqual([]);
});

test("a price change closes a crossed take-profit", async ({ page, browser }) => {
  const { email } = await register(page);
  trackChartRequests(page);
  fund(email, "DEMO", "USD", "1000");
  const admin = await adminPage(browser);
  await setPrice(admin, "BTC", "50000");

  const reference = await placeTrade(page, "100", "51000");
  await expect(page.getByTestId("open-trades").getByTestId(`trade-${reference}`)).toBeVisible();
  // Not crossed: still open.
  expect(await setPrice(admin, "BTC", "50500")).not.toMatch(/closed/);
  await page.goto("/trade");
  await expect(page.getByTestId("open-trades").getByTestId(`trade-${reference}`)).toBeVisible();

  expect(await setPrice(admin, "BTC", "52000")).toMatch(/\d+ trades? closed/);
  await page.goto("/trade");
  const closed = page.getByTestId("closed-trades").getByTestId(`trade-${reference}`);
  await expect(closed).toContainText("Take profit");
  // Closed at the take-profit level, not at the 52000 that crossed it: 100 x 5 x (51000 - 50000) / 50000.
  await expect(closed.getByTestId(`pnl-${reference}`)).toHaveAttribute("data-pnl", "10");
  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("1010 USD");
  await setPrice(admin, "BTC", "50000");
});

test("admin closes a REAL trade at an entered price and the user sees Simulated result set by admin", async ({ page, browser }) => {
  const { email } = await register(page);
  trackChartRequests(page);
  fund(email, "REAL", "USD", "1000");
  const admin = await adminPage(browser);
  await setPrice(admin, "BTC", "50000");
  await useMode(page, "REAL");
  const reference = await placeTrade(page, "100");

  await admin.goto("/manage/trades");
  const row = openRow(admin, reference);
  await expect(row).toContainText("Real");
  await expect(row.getByTestId("no-result")).toHaveCount(0);
  await row.getByRole("button", { name: "Close at price" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Price").fill("51500");
  await dialog.getByLabel("Reason").fill("agreed with the student");
  await submitDialog(admin, "Close at price", false);
  await expect(dialog.locator("p[role='status']")).toContainText(`Trade ${reference} closed at 51500 USD`);
  await admin.keyboard.press("Escape");
  await expect(openRow(admin, reference)).toHaveCount(0);
  await expect(admin.getByTestId("trades-closed").getByTestId(/^trade-row-/).filter({ hasText: reference })).toContainText("Simulated");

  await page.goto("/trade");
  const closed = page.getByTestId("closed-trades").getByTestId(`trade-${reference}`);
  await expect(closed).toContainText("Simulated result set by admin");
  // 100 x 5 x (51500 - 50000) / 50000
  await expect(closed.getByTestId(`pnl-${reference}`)).toHaveAttribute("data-pnl", "15");
  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("1015 USD");
});

test("admin sets a result on a REAL trade", async ({ page, browser }) => {
  const { email } = await register(page);
  trackChartRequests(page);
  fund(email, "REAL", "USD", "1000");
  const admin = await adminPage(browser);
  await setPrice(admin, "BTC", "50000");
  await useMode(page, "REAL");
  const reference = await placeTrade(page, "100");

  await admin.goto("/manage/trades");
  await openRow(admin, reference).getByRole("button", { name: "Close with result" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Result (USD)").fill("30");
  await dialog.getByLabel("Reason").fill("agreed with the student");
  await submitDialog(admin, "Close with result", false);
  await expect(dialog.locator("p[role='status']")).toContainText(`Trade ${reference} closed with a simulated result`);
  await admin.keyboard.press("Escape");
  await expect(openRow(admin, reference)).toHaveCount(0);

  await page.goto("/trade");
  const closed = page.getByTestId("closed-trades").getByTestId(`trade-${reference}`);
  await expect(closed).toContainText("Simulated result set by admin");
  await expect(closed.getByTestId(`pnl-${reference}`)).toHaveAttribute("data-pnl", "30");
  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("1030 USD");
});
