import { expect, test } from "@playwright/test";
import { ADMIN, PASSWORD, login, register, uniqueEmail } from "./helpers";

test("a normal user gets a 403 on /manage and never sees the Manage link", async ({ page }) => {
  await register(page);
  await expect(page.getByRole("link", { name: "Manage", exact: true })).toHaveCount(0);
  await expect(page.getByText("Standard account").first()).toBeVisible();
  const response = await page.goto("/manage");
  expect(response?.status()).toBe(403);
  await expect(page.getByText("You don't have access to this page")).toBeVisible();
});

test("the seeded admin sees Manage and can open it", async ({ page }) => {
  await login(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("Admin account").first()).toBeVisible();
  await expect(page.getByTestId("verified-badge").first()).toBeVisible();
  await page.getByRole("link", { name: "Manage", exact: true }).click();
  await expect(page).toHaveURL(/\/manage\/users$/);
  await expect(page.getByRole("heading", { name: "Users", exact: true })).toBeVisible();
});

test("a new user is unverified, so no verified badge", async ({ page }) => {
  await register(page);
  await expect(page.getByTestId("verified-badge")).toHaveCount(0);
});

test("an anonymous visitor on /manage is sent to login, not shown a 403", async ({ request }) => {
  const response = await request.get("/manage", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers()["location"]).toContain("/login");
});

// Review focus 2
test("a sign-up request cannot choose its own role or verification", async ({ request }) => {
  const response = await request.post("/api/auth/sign-up/email", {
    headers: { Origin: "http://localhost:3000" },
    data: {
      email: uniqueEmail("inject"),
      password: PASSWORD,
      name: "Eve Mallory",
      firstName: "Eve",
      lastName: "Mallory",
      country: "GB",
      phone: "+442071234567",
      accountCurrency: "USD",
      role: "ADMIN",
      verificationStatus: "VERIFIED",
    },
  });
  expect(response.ok()).toBe(true);
  const body = await response.json();
  expect(body.user.role).toBe("USER");
  expect(body.user.verificationStatus).toBe("UNVERIFIED");

  // The cookie from that sign-up must not open the admin area either.
  const manage = await request.get("/manage", { maxRedirects: 0 });
  expect(manage.status()).toBe(403);
});
