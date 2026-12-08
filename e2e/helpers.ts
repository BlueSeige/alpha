import "dotenv/config";
import fs from "node:fs";
import { expect, type Page } from "@playwright/test";
import { devOutboxPath } from "../src/lib/email";

export const ADMIN = {
  email: process.env.ADMIN_EMAIL ?? "admin@primestonecapitals.com",
  password: process.env.ADMIN_PASSWORD ?? "Admin-Pass-12345",
};
export const PASSWORD = "correct horse battery";

export function uniqueEmail(prefix = "e2e") {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

/** Fill and submit the register form. By default waits until the dashboard is showing. */
export async function register(
  page: Page,
  options: { email?: string; password?: string; waitForDashboard?: boolean; currency?: string } = {},
) {
  const email = options.email ?? uniqueEmail();
  const password = options.password ?? PASSWORD;
  await page.goto("/register");
  await page.getByLabel("First name").fill("Ada");
  await page.getByLabel("Last name").fill("Lovelace");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Country").selectOption("GB");
  if (options.currency) await page.getByLabel("Account currency").selectOption(options.currency);
  await page.getByLabel("Phone number").fill("2071234567");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Repeat password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  if (options.waitForDashboard ?? true) {
    await expect(page).toHaveURL(/\/dashboard$/);
  }
  return { email, password };
}

/** Open /login (optionally with ?next=) and submit credentials. */
export async function login(page: Page, email: string, password: string, next?: string) {
  await page.goto(next === undefined ? "/login" : `/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

export async function logout(page: Page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** The newest toast (sonner puts new ones first), optionally the newest one containing `text`. Confirmations are toasts now, not inline paragraphs. */
export const toast = (page: Page, text?: string | RegExp) => {
  const all = page.locator("[data-sonner-toast]");
  return (text === undefined ? all : all.filter({ hasText: text })).first();
};

/** Visible form/status errors. Avoids role=alert queries, which also match Next's route announcer. */
export const errorText = (page: Page) => page.locator("p[role='alert']");

export async function readResetLink(email: string): Promise<string> {
  const file = devOutboxPath(email);
  await expect.poll(() => fs.existsSync(file), { timeout: 15_000 }).toBe(true);
  const match = fs.readFileSync(file, "utf8").match(/https?:\/\/\S+/);
  if (!match) throw new Error(`No link found in ${file}`);
  return match[0];
}

export function resetMailExists(email: string): boolean {
  return fs.existsSync(devOutboxPath(email));
}
