import { execSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN, login, register, toast } from "./helpers";

// Several tests drive two signed-in browsers through slow dev-server pages and server actions.
test.describe.configure({ timeout: 180_000 });

/** Page errors and console errors (hydration, render, failed actions) fail the test that caused them. */
let pageProblems: string[] = [];
function watch(page: Page) {
  page.on("pageerror", (error) => pageProblems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    // The chart script is blocked on purpose; the browser logs its failed request as a console error.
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

/** The chart is a third-party script: block it so the tests stay offline. */
async function offline(page: Page) {
  await page.context().route("https://s3.tradingview.com/**", (route) => route.abort());
}

/** A server started without PRICE_FEED=stub would read live Binance prices: fail loudly instead. */
async function expectStubFeed(page: Page) {
  const response = await page.request.get("/api/prices");
  expect(response.status()).toBe(200);
  expect((await response.json()).feed, "Start the dev server with PRICE_FEED=stub (pnpm e2e starts one so when none is running)").toBe("stub");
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

/** Opens a BTC trade from the ticket, through the confirmation, and returns its reference. */
async function placeTrade(page: Page, amount: string, direction: "Buy" | "Sell" = "Buy"): Promise<string> {
  await page.goto("/trade?symbol=BTC");
  await page.getByTestId("trade-ticket").getByRole("tab", { name: direction }).click();
  const form = page.getByTestId("order-form");
  await expect(form.getByTestId("ticket-price")).not.toHaveText("—");
  await form.getByLabel("Amount (USD)").fill(amount);
  await form.getByRole("button", { name: `${direction} BTC` }).click();
  await expect(form.locator("p[role='alert']")).toContainText(`The most you can lose is $${Number(amount).toFixed(2)}`);
  await form.getByRole("button", { name: "Confirm" }).click();
  const status = toast(page, "Trade opened");
  await expect(status).toContainText(`${direction}`);
  const reference = ((await status.textContent()) ?? "").match(/TRD-[A-Z0-9]{8}/)?.[0];
  if (!reference) throw new Error("No trade reference in the confirmation");
  return reference;
}

/** Exact decimal addition for the balance check (4 decimal places, like USD in the ledger). */
// BigInt literals (10n) need a newer TypeScript target than the project uses.
const ZERO = BigInt(0);
const TEN_THOUSAND = BigInt(10000);
const units = (value: string) => {
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = value.replace("-", "").split(".");
  const n = BigInt(whole) * TEN_THOUSAND + BigInt((fraction + "0000").slice(0, 4));
  return negative ? -n : n;
};
const plain = (n: bigint) => {
  const negative = n < ZERO;
  const abs = negative ? -n : n;
  const fraction = (abs % TEN_THOUSAND).toString().padStart(4, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${abs / TEN_THOUSAND}${fraction ? `.${fraction}` : ""}`;
};

test("Markets: tabs, search, a star that stays, live prices and the link to Trade", async ({ page }) => {
  await register(page);
  await expectStubFeed(page);
  await page.goto("/markets");
  await expect(page.getByRole("tab", { name: "Crypto" })).toHaveAttribute("aria-selected", "true");
  const btc = page.getByTestId("market-BTC");
  await expect(btc).toContainText("$");
  // Prices refresh by polling: the stub price moves every second.
  const first = await btc.locator("td").nth(1).textContent();
  await expect.poll(async () => btc.locator("td").nth(1).textContent(), { timeout: 15_000 }).not.toBe(first);

  await page.getByRole("tab", { name: "Stock" }).click();
  await expect(page.getByTestId("stock-note")).toHaveText("Stocks are quoted by the platform's own market.");
  const aapl = page.getByTestId("market-AAPL");
  await expect(aapl).toContainText("$");
  await expect(aapl.getByRole("link", { name: "AAPL" })).toHaveAttribute("href", "/trade?symbol=AAPL");
  // EURUSD and XAU are in the recorded instrument list (Task 6); if the verification removed EURUSD, use another listed major.
  await page.getByRole("tab", { name: "Forex" }).click();
  await expect(page.getByTestId("market-EURUSD")).toBeVisible();
  await page.getByRole("tab", { name: "Commodities" }).click();
  await expect(page.getByTestId("market-XAU")).toBeVisible();

  await page.getByRole("tab", { name: "Crypto" }).click();
  await page.getByLabel("Search markets").fill("ethereum");
  await expect(page.getByTestId("market-ETH")).toBeVisible();
  await expect(page.getByTestId("market-BTC")).toHaveCount(0);
  await page.getByLabel("Search markets").fill("");

  await page.getByRole("button", { name: "Star ETH" }).click();
  await expect(page.getByRole("button", { name: "Star ETH" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("markets-table").locator("tbody tr").first()).toHaveAttribute("data-testid", "market-ETH");
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole("button", { name: "Star ETH" })).toHaveAttribute("aria-pressed", "true", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });

  await page.getByTestId("market-BTC").getByRole("link", { name: "BTC" }).click();
  await expect(page).toHaveURL(/\/trade\?symbol=BTC$/);
});

test("a trade locks its stake, shows under Open, and Close now pays the result into the balance", async ({ page }) => {
  const { email } = await register(page);
  await offline(page);
  await expectStubFeed(page);
  fund(email, "DEMO", "USD", "1000");

  await page.goto("/trade?symbol=BTC");
  await expect(page.getByTestId("demo-banner")).toHaveText("Demo account: results are simulated");
  await expect(page.getByTestId("tv-chart")).toHaveAttribute("data-symbol", "BINANCE:BTCUSDT");
  await expect(page.getByTestId("usd-available")).toHaveText("$1,000.00");
  await expect(page.getByTestId("leverage-value")).toHaveText("5x");

  const reference = await placeTrade(page, "100");
  const openRow = page.getByTestId("open-trades").getByTestId(`trade-${reference}`);
  await expect(openRow).toContainText("BTC · 5x · 2m");
  await expect(openRow.getByTestId("countdown")).not.toHaveText("…");

  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("1000 USD");
  await expect(page.getByTestId("asset-USD")).toContainText("100 locked");

  await page.goto("/trade");
  await page.getByTestId("open-trades").getByTestId(`trade-${reference}`).getByRole("button", { name: "Close now" }).click();
  const closedRow = page.getByTestId("closed-trades").getByTestId(`trade-${reference}`);
  await expect(closedRow).toContainText("Closed by you");
  const pnl = (await closedRow.getByTestId(`pnl-${reference}`).getAttribute("data-pnl")) ?? "";
  expect(pnl).toMatch(/^-?\d+(\.\d{1,4})?$/);

  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText(`${plain(units("1000") + units(pnl))} USD`);
  await expect(page.getByTestId("asset-USD")).not.toContainText("locked");
  await expect(page.getByTestId("activity-list")).toContainText("Trade closed");
});

test("an admin closes trades with a result or at the live price, on any account", async ({ page, browser }) => {
  const { email } = await register(page);
  await offline(page);
  await expectStubFeed(page);
  fund(email, "DEMO", "USD", "1000");
  fund(email, "REAL", "USD", "1000");
  const demoRef = await placeTrade(page, "50");
  await useMode(page, "REAL");
  await page.goto("/trade?symbol=BTC");
  await expect(page.getByTestId("demo-banner")).toHaveCount(0);
  const realRef = await placeTrade(page, "50", "Sell");

  const admin = await adminPage(browser);
  await admin.goto("/manage/trades");
  await expect(admin.getByTestId("count-trades")).toBeVisible();
  const openRow = (ref: string) => admin.getByTestId("trades-open").getByTestId(/^trade-row-/).filter({ hasText: ref });
  await expect(openRow(realRef)).toContainText(email);
  for (const name of ["Add profit", "Close at live price", "Close at price", "Close with result"]) {
    await expect(openRow(realRef).getByRole("button", { name })).toBeVisible();
  }

  // A profit added while the trade keeps running stacks on whatever closes it later.
  await openRow(demoRef).getByRole("button", { name: "Add profit" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Profit (USD)").fill("5");
  await dialog.getByLabel("Reason").fill("good session");
  await dialog.getByRole("button", { name: "Add profit" }).click();
  await expect(toast(admin, "got a profit of 5 USD")).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(openRow(demoRef)).toBeVisible();

  await openRow(demoRef).getByRole("button", { name: "Close with result" }).click();
  await dialog.getByLabel("Result (USD)").fill("25");
  await dialog.getByLabel("Reason").fill("demo coaching session");
  await dialog.getByRole("button", { name: "Close with result" }).click();
  await expect(openRow(demoRef)).toHaveCount(0);
  await expect(admin.getByTestId("trades-closed").getByTestId(/^trade-row-/).filter({ hasText: demoRef })).toContainText("Closed by market");

  await openRow(realRef).getByRole("button", { name: "Close at live price" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Close trade" }).click();
  await expect(openRow(realRef)).toHaveCount(0);

  await useMode(page, "DEMO");
  await page.goto("/trade");
  const closed = page.getByTestId("closed-trades").getByTestId(`trade-${demoRef}`);
  await expect(closed).toContainText("Closed by market");
  await expect(closed.getByTestId(`pnl-${demoRef}`)).toHaveAttribute("data-pnl", "30");
  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("1030 USD");

  // The admin's read-only view shows the history without any way to act on it.
  const userHref = (await admin.getByTestId("trades-closed").getByTestId(/^trade-row-/).filter({ hasText: demoRef }).getByRole("link").first().getAttribute("href")) ?? "";
  await admin.goto(`/view/${userHref.split("/").pop()}/trades?mode=DEMO`);
  await expect(admin.getByTestId("view-banner")).toBeVisible();
  await expect(admin.getByTestId("closed-trades")).toContainText("Closed by market");
  await expect(admin.getByRole("button", { name: "Close now" })).toHaveCount(0);
  await expect(admin.getByTestId("trade-ticket")).toHaveCount(0);
});

test("Convert swaps two assets, appears under Swaps and moves the balances", async ({ page }) => {
  const { email } = await register(page);
  await offline(page);
  await expectStubFeed(page);
  fund(email, "DEMO", "USD", "500");

  await page.goto("/trade");
  await page.getByTestId("trade-ticket").getByRole("tab", { name: "Convert" }).click();
  const form = page.getByTestId("convert-form");
  await form.getByLabel("From").selectOption("USD");
  await form.getByLabel("To").selectOption("BTC");
  await form.getByLabel("Amount").fill("100");
  await expect(form.getByTestId("convert-estimate")).not.toHaveText("0.00000000");
  await form.getByRole("button", { name: "Convert" }).click();
  await expect(toast(page, "Swap confirmed")).toContainText("Converted. You received");

  await page.getByTestId("my-trades").getByRole("tab", { name: "Swaps" }).click();
  await expect(page.getByTestId("swaps-table").locator("tbody tr").first()).toContainText("-100 USD");
  await expect(page.getByTestId("swaps-table").locator("tbody tr").first()).toContainText("BTC");

  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("400 USD");
  await expect(page.getByTestId("holding-BTC")).toBeVisible();
  await expect(page.getByTestId("activity-list")).toContainText("Swap");
});

test("a trading lock shows its reason and blocks the ticket", async ({ page, browser }) => {
  const { email } = await register(page);
  await offline(page);
  fund(email, "DEMO", "USD", "100");
  const admin = await adminPage(browser);
  await admin.goto(`/manage/users?q=${encodeURIComponent(email)}`);
  await admin.getByRole("link", { name: "Ada Lovelace" }).first().click();
  await admin.getByRole("navigation", { name: "User sections" }).getByRole("link", { name: "Actions", exact: true }).click();
  await admin.getByRole("button", { name: "Lock trading" }).click();
  await admin.getByLabel("Reason").fill("risk review");
  await admin.getByRole("button", { name: "Lock trading" }).last().click();
  await admin.getByRole("button", { name: "Confirm" }).click();
  await expect(toast(admin)).toContainText("Restriction applied");

  await page.goto("/trade?symbol=BTC");
  await expect(page.getByTestId("restriction-banner")).toContainText("risk review");
  await expect(page.getByTestId("trade-ticket")).toContainText("Trading is locked: risk review");
  const form = page.getByTestId("order-form");
  await form.getByLabel("Amount (USD)").fill("10");
  await expect(form.getByRole("button", { name: "Buy BTC" })).toBeDisabled();
  await page.getByTestId("trade-ticket").getByRole("tab", { name: "Convert" }).click();
  await page.getByTestId("convert-form").getByLabel("Amount").fill("10");
  await expect(page.getByTestId("convert-form").getByRole("button", { name: "Convert" })).toBeDisabled();
});

test("the simulation notice is absent with the switch off", async ({ page, browser }) => {
  await offline(page);
  await page.goto("/login");
  await expect(page.getByTestId("simulation-notice")).toHaveCount(0);
  await register(page);
  await page.goto("/trade");
  await expect(page.getByTestId("trade-ticket")).toBeVisible();
  await expect(page.getByTestId("simulation-notice")).toHaveCount(0);
  await page.goto("/deposit");
  await expect(page.getByTestId("example-details-notice")).toHaveCount(0);
  const admin = await adminPage(browser);
  await admin.goto("/manage/trades");
  await expect(admin.getByTestId("simulation-notice")).toHaveCount(0);
  // The Prices tab only exists in simulation mode.
  await expect(admin.getByRole("link", { name: "Prices" })).toHaveCount(0);
});
