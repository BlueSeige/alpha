import { expect, test } from "@playwright/test";
import { errorText, login, logout, register } from "./helpers";

test("registering signs the user in and the session survives a reload", async ({ page }) => {
  await register(page);
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  await expect(page.getByText("Ada Lovelace").first()).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("logging out ends the session and logging back in works", async ({ page }) => {
  const { email, password } = await register(page);
  await logout(page);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  await login(page, email, password);
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("a wrong password is rejected", async ({ page, context }) => {
  const { email } = await register(page);
  await context.clearCookies();
  await login(page, email, "definitely the wrong password");
  await expect(errorText(page)).toContainText(/invalid email or password/i);
  await expect(page).toHaveURL(/\/login/);
});

// Review focus 1
test("registering with an email that already exists explains why", async ({ page, context }) => {
  const { email } = await register(page);
  await context.clearCookies();
  await register(page, { email, waitForDashboard: false });
  await expect(errorText(page)).toContainText("An account with this email already exists");
  await expect(page).toHaveURL(/\/register$/);
});

// Review focus 3
test("a signed-in user opening /login or /register goes to the dashboard", async ({ page }) => {
  await register(page);
  await page.goto("/login");
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/register");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("a visitor is sent to /login and back to the page they wanted", async ({ page, context }) => {
  const { email, password } = await register(page);
  await context.clearCookies();
  await page.goto("/markets");
  await expect(page).toHaveURL(/\/login\?next=%2Fmarkets/);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/markets$/);
});

// Review focus 4
test("?next= can never redirect off the site", async ({ page, context }) => {
  const { email, password } = await register(page);
  for (const hostile of ["//evil.com", "https://evil.com", "javascript:alert(1)"]) {
    await context.clearCookies();
    await login(page, email, password, hostile);
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(new URL(page.url()).hostname).toBe("localhost");
  }
});

// Regression: country names come from Intl, which differs between the server's Node and the browser,
// so the register form must render the server-provided list or React discards the SSR HTML and clears input.
test("the auth pages hydrate cleanly and keep what the visitor has typed", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });

  for (const path of ["/login", "/register", "/reset-password"]) {
    await page.goto(path);
    await page.getByLabel("Email address").fill("typed@example.com");
    await page.waitForTimeout(1500);
    await expect(page.getByLabel("Email address")).toHaveValue("typed@example.com");
  }
  expect(problems.filter((p) => /hydrat/i.test(p))).toEqual([]);
});
