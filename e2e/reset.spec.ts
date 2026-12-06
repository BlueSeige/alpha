import { expect, test } from "@playwright/test";
import { PASSWORD, errorText, login, logout, readResetLink, register, resetMailExists, uniqueEmail } from "./helpers";

test("a user can reset a forgotten password with the emailed link", async ({ page }) => {
  const { email } = await register(page);
  await logout(page);

  await page.goto("/reset-password");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.locator("p[role='status']")).toContainText("If an account exists");

  await page.goto(await readResetLink(email));
  await expect(page).toHaveURL(/\/reset-password\/confirm\?token=/);

  const newPassword = "a brand new password";
  await page.getByLabel("New password", { exact: true }).fill(newPassword);
  await page.getByLabel("Repeat new password", { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page).toHaveURL(/\/login\?reset=1/);
  await expect(page.locator("p[role='status']")).toContainText("Your password has been reset");

  await login(page, email, PASSWORD);
  await expect(errorText(page)).toContainText(/invalid email or password/i);
  await login(page, email, newPassword);
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("an invalid reset link shows an error and offers a new one", async ({ page }) => {
  await page.goto("/api/auth/reset-password/not-a-real-token?callbackURL=/reset-password/confirm");
  await expect(page).toHaveURL(/\/reset-password\/confirm\?error=/);
  await expect(errorText(page)).toContainText("This reset link is invalid or has expired.");
  await expect(page.getByRole("link", { name: "Request a new link" })).toBeVisible();
});

test("asking for a reset for an unknown email looks the same and sends nothing", async ({ page }) => {
  const unknown = uniqueEmail("nobody");
  await page.goto("/reset-password");
  await page.getByLabel("Email address").fill(unknown);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.locator("p[role='status']")).toContainText("If an account exists");
  await page.waitForTimeout(1500);
  expect(resetMailExists(unknown)).toBe(false);
});
