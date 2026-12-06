import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-next";

describe("safeNextPath", () => {
  it("keeps same-site absolute paths, including query strings", () => {
    expect(safeNextPath("/markets")).toBe("/markets");
    expect(safeNextPath("/earn/stake?tab=active")).toBe("/earn/stake?tab=active");
  });

  it("defaults to the dashboard when empty", () => {
    expect(safeNextPath(undefined)).toBe("/dashboard");
    expect(safeNextPath(null)).toBe("/dashboard");
    expect(safeNextPath("")).toBe("/dashboard");
  });

  it("rejects anything that could leave the site", () => {
    for (const hostile of [
      "//evil.com",
      "https://evil.com",
      "http://evil.com/x",
      "javascript:alert(1)",
      "/\\evil.com",
      "/\t/evil.com",
      "/\n/evil.com",
      "evil.com",
      "markets",
    ]) {
      expect(safeNextPath(hostile)).toBe("/dashboard");
    }
  });

  it("never loops back to the auth pages", () => {
    expect(safeNextPath("/login")).toBe("/dashboard");
    expect(safeNextPath("/login?next=/x")).toBe("/dashboard");
    expect(safeNextPath("/register")).toBe("/dashboard");
  });
});
