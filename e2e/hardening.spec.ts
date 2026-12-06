import { expect, test, type APIRequestContext } from "@playwright/test";
import { PASSWORD, readResetLink, uniqueEmail } from "./helpers";

const ORIGIN = { Origin: "http://localhost:3000" };

const validBody = (email: string) => ({
  email,
  password: PASSWORD,
  name: "Ada Lovelace",
  firstName: "Ada",
  lastName: "Lovelace",
  country: "GB",
  phone: "+442071234567",
  accountCurrency: "USD",
});

async function signUp(request: APIRequestContext, overrides: Record<string, unknown> = {}) {
  const email = uniqueEmail("hard");
  const response = await request.post("/api/auth/sign-up/email", {
    headers: ORIGIN,
    data: { ...validBody(email), ...overrides },
  });
  return { email, response };
}

test("a signed-in user cannot change their account currency or referral code afterwards", async ({ request }) => {
  const { response } = await signUp(request, { referredByCode: "FRIEND-1" });
  expect(response.ok()).toBe(true);

  for (const change of [{ accountCurrency: "EUR" }, { referredByCode: "SOMEONE-ELSE" }]) {
    const update = await request.post("/api/auth/update-user", { headers: ORIGIN, data: change });
    expect(update.status(), JSON.stringify(change)).toBe(400);
  }

  const session = await (await request.get("/api/auth/get-session")).json();
  expect(session.user.accountCurrency).toBe("USD");
  expect(session.user.referredByCode).toBe("FRIEND-1");
});

test("sign-up values are validated on the server, not just in the browser", async ({ request }) => {
  for (const bad of [
    { accountCurrency: "JPY" },
    { country: "ZZ" },
    { phone: "not a phone" },
    { firstName: "x".repeat(500) },
    { referredByCode: "bad code!" },
  ]) {
    const { response } = await signUp(request, bad);
    expect(response.status(), JSON.stringify(bad)).toBe(400);
  }
});

test("resetting a password signs out every other session", async ({ request, playwright }) => {
  const { email, response } = await signUp(request);
  expect(response.ok()).toBe(true);
  expect((await (await request.get("/api/auth/get-session")).json())?.user?.email).toBe(email);

  const asked = await request.post("/api/auth/request-password-reset", {
    headers: ORIGIN,
    data: { email, redirectTo: "/reset-password/confirm" },
  });
  expect(asked.ok()).toBe(true);

  // Follow the emailed link without redirects to read the token Better Auth puts in the Location header.
  const link = await readResetLink(email);
  const hop = await request.get(link, { maxRedirects: 0 });
  const token = new URL(hop.headers()["location"], "http://localhost:3000").searchParams.get("token");
  expect(token).toBeTruthy();

  const stranger = await playwright.request.newContext({ baseURL: "http://localhost:3000" });
  const reset = await stranger.post("/api/auth/reset-password", {
    headers: ORIGIN,
    data: { newPassword: "a brand new password", token },
  });
  expect(reset.ok()).toBe(true);
  await stranger.dispose();

  // The original session (the cookie held by `request`) must now be dead.
  expect((await (await request.get("/api/auth/get-session")).text()).trim()).toBe("null");
});
