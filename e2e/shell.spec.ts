import { expect, test } from "@playwright/test";
import { buildNav, flattenNav } from "../src/config/nav";
import { ADMIN, login, register } from "./helpers";

test("the admin shell has every sidebar entry from the reference and the popovers work", async ({ page }) => {
  await login(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/dashboard$/);

  const nav = page.getByRole("navigation", { name: "Main" });
  for (const label of [
    "Dashboard", "Deposit", "Withdraw", "Assets", "Settings",
    "Cold Storage", "Cards", "Subscribe", "Signals", "Connect wallet",
    "Investing", "Copy trading", "Mining", "Real Estate", "Stake", "Referrals",
    "Markets", "Trade", "Manage",
  ]) {
    await expect(nav.getByRole("link", { name: label, exact: true })).toBeVisible();
  }

  // Groups collapse and expand.
  await nav.getByRole("button", { name: "Services" }).click();
  await expect(nav.getByRole("link", { name: "Cold Storage", exact: true })).toBeHidden();
  await nav.getByRole("button", { name: "Services" }).click();
  await expect(nav.getByRole("link", { name: "Cold Storage", exact: true })).toBeVisible();

  await page.screenshot({ path: "test-results/shell-dashboard.png" });

  await page.getByTestId("account-switcher").click();
  await page.screenshot({ path: "test-results/shell-account-switcher.png" });
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Account menu" }).click();
  for (const text of ["Account Summary", "Total Deposits", "Total Withdrawals", "Total Profits", "Total trades", "Add funds", "Notifications", "Log out", "Admin account"]) {
    await expect(page.getByText(text, { exact: true }).first()).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "UPGRADE" })).toBeVisible();
  await page.screenshot({ path: "test-results/shell-profile-popover.png" });
});

test("every sidebar link and the notifications page resolve for an admin", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/dashboard$/);

  const hrefs = [...flattenNav(buildNav("ADMIN")).map((l) => l.href), "/notifications"];
  for (const href of hrefs) {
    const response = await page.goto(href);
    expect(response?.status(), href).toBe(200);
    await expect(page.locator("h1, h2").first(), href).toBeVisible();
  }
});

test("the sidebar becomes a drawer on small screens", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await register(page);

  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav).toBeHidden();
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(nav).toBeVisible();
  await nav.getByRole("link", { name: "Markets", exact: true }).click();
  await expect(page).toHaveURL(/\/markets$/);
  await expect(nav).toBeHidden();
});

test("the web app manifest and icons are served", async ({ request }) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBe(true);
  const body = await manifest.json();
  expect(body.name).toBe("Primestone Capitals");
  for (const icon of body.icons) {
    const res = await request.get(icon.src);
    expect(res.ok(), icon.src).toBe(true);
    expect(res.headers()["content-type"]).toContain("image/png");
  }
});
