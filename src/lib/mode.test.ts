import { describe, expect, it } from "vitest";
import { ACCOUNT_MODES, MODE_COOKIE, parseMode } from "@/lib/mode";

describe("parseMode", () => {
  it("accepts exactly REAL and DEMO", () => {
    expect(parseMode("REAL")).toBe("REAL");
    expect(parseMode("DEMO")).toBe("DEMO");
  });

  it("falls back to DEMO for missing or tampered values", () => {
    for (const bad of [undefined, null, "", "real", "Real", "ADMIN", "garbage", "REAL ", "DEMO,REAL"]) {
      expect(parseMode(bad)).toBe("DEMO");
    }
  });

  it("exposes the cookie name and the modes", () => {
    expect(MODE_COOKIE).toBe("ps_mode");
    expect(ACCOUNT_MODES).toEqual(["DEMO", "REAL"]);
  });
});
