import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "@/proxy";

function request(pathAndQuery: string, cookie?: string) {
  return new NextRequest(`http://localhost:3000${pathAndQuery}`, {
    headers: cookie ? { cookie } : {},
  });
}

const passesThrough = (res: Response) => res.headers.get("x-middleware-next") === "1";

describe("proxy", () => {
  it("redirects visitors without a session cookie to /login and remembers the destination", () => {
    const res = proxy(request("/markets?tab=1"));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/markets?tab=1");
  });

  it("lets visitors with a session cookie through", () => {
    expect(passesThrough(proxy(request("/dashboard", "better-auth.session_token=abc.def")))).toBe(true);
  });

  it("always lets the public auth pages through", () => {
    for (const p of ["/login", "/register", "/reset-password", "/reset-password/confirm?token=x"]) {
      expect(passesThrough(proxy(request(p)))).toBe(true);
    }
  });

  it("does not treat a cookie with a different name as a session", () => {
    expect(proxy(request("/dashboard", "session_token=abc")).status).toBe(307);
  });
});
