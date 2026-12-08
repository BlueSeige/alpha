import { describe, expect, it } from "vitest";
import { isPublicPath } from "@/lib/public-paths";

describe("isPublicPath", () => {
  it("allows the auth pages and anything beneath them", () => {
    for (const p of ["/", "/login", "/login/", "/register", "/reset-password", "/reset-password/confirm", "/api/cron/settle-trades", "/api/health", "/api/earn/image/abc123"]) {
      expect(isPublicPath(p)).toBe(true);
    }
  });

  it("does not allow lookalikes or app pages", () => {
    for (const p of ["/dashboardx", "/dashboard", "/manage", "/loginx", "/login-help", "/registered", "/reset-passwords", "/api/cronx", "/api/prices", "/api/healthz", "/api/health-check", "/api/earn", "/api/earn/imagex/abc", "/api/earn/positions"]) {
      expect(isPublicPath(p)).toBe(false);
    }
  });
});
