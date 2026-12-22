import { expect, test } from "@playwright/test";
import { ADMIN, login, register, toast } from "./helpers";

/** Opens the floating support chat and switches to the conversation tab. */
async function openChat(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Open the support chat" }).click();
  await expect(page.getByText("Hi there!")).toBeVisible();
  await page.getByRole("button", { name: /Chat with us now/ }).click();
}

test("a user's support message reaches the admin inbox and the reply comes back", async ({ page }) => {
  const { email } = await register(page);
  await openChat(page);
  await page.getByRole("textbox", { name: "Message" }).fill("How do I deposit?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("How do I deposit?")).toBeVisible();

  const admin = await page.context().newPage();
  await login(admin, ADMIN.email, ADMIN.password);
  await admin.goto("/manage/support");
  await expect(admin.getByTestId("support-list")).toBeVisible();
  const row = admin.locator("[data-testid='support-list'] li", { hasText: email });
  await expect(row).toContainText("How do I deposit?");
  await expect(row).toContainText("Waiting for reply");
  await row.getByRole("link").click();
  await expect(admin.getByTestId("support-thread")).toBeVisible();
  await expect(admin.getByTestId("support-message-user")).toContainText("How do I deposit?");
  await admin.getByRole("textbox", { name: "Reply" }).fill("Sure! Open the Deposit page from the menu.");
  await admin.getByRole("button", { name: "Send reply" }).click();
  await expect(toast(admin, "Reply sent")).toBeVisible();
  await expect(admin.getByTestId("support-message-admin")).toContainText("Deposit page");

  await page.reload();
  await openChat(page);
  await expect(page.getByText("Sure! Open the Deposit page from the menu.")).toBeVisible();
});

test("closing a conversation lets the user start a fresh one", async ({ page }) => {
  const { email } = await register(page);
  await openChat(page);
  await page.getByRole("textbox", { name: "Message" }).fill("First question");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("First question")).toBeVisible();

  const admin = await page.context().newPage();
  await login(admin, ADMIN.email, ADMIN.password);
  await admin.goto("/manage/support");
  await admin.locator("[data-testid='support-list'] li", { hasText: email }).getByRole("link").click();
  await admin.getByRole("button", { name: "Close conversation" }).click();
  await expect(toast(admin, "Conversation closed")).toBeVisible();
  await expect(admin.getByRole("button", { name: "Reopen conversation" })).toBeVisible();

  await page.reload();
  await openChat(page);
  await expect(page.getByText("This conversation is closed")).toBeVisible();
  await page.getByRole("textbox", { name: "Message" }).fill("New question");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("New question")).toBeVisible();

  await admin.goto("/manage/support");
  await expect(admin.locator("[data-testid='support-list'] li", { hasText: email })).toHaveCount(2);
});

test("the admin sets the trading progress and the user's dashboard shows it", async ({ page }) => {
  const { email } = await register(page);
  const admin = await page.context().newPage();
  await login(admin, ADMIN.email, ADMIN.password);
  await admin.goto(`/manage/users?q=${encodeURIComponent(email)}`);
  await admin.locator("[data-testid='users-table'] tbody tr", { hasText: email }).getByRole("link").first().click();
  await expect(admin.getByTestId("user-name")).toHaveText("Ada Lovelace");
  await admin.goto(`${admin.url().replace(/\/$/, "")}/actions`);
  await admin.getByRole("button", { name: "Set trading progress" }).click();
  await admin.getByLabel("Progress (%)").fill("42");
  await admin.getByRole("button", { name: "Save" }).click();
  await expect(toast(admin, "Trading progress set to 42%")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("trading-progress")).toHaveText("42%");
});