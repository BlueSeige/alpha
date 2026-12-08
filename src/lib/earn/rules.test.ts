import { afterEach, describe, expect, it, vi } from "vitest";
import { PLATFORM_PRODUCT_DEMO_ONLY } from "@/lib/earn/labels";
import { accruedSoFar, assertPlatformProductAllowed, computeYield, copyPayout, platformProductAllowed } from "@/lib/earn/rules";

afterEach(() => vi.unstubAllEnvs());

describe("computeYield", () => {
  it("rounds down to the asset scale and never up", () => {
    expect(computeYield("100", "1.5", 8).toFixed()).toBe("1.5");
    expect(computeYield("0.00000007", "50", 8).toFixed()).toBe("0.00000003"); // 0.000000035 floors
    expect(computeYield("100", "0.3333", 2).toFixed()).toBe("0.33");
  });

  it("is zero with a zero ROI", () => {
    expect(computeYield("500", "0", 4).toFixed()).toBe("0");
  });
});

describe("accruedSoFar", () => {
  const start = new Date("2026-12-01T00:00:00Z");
  const position = { principal: "100", roiPct: "10", startedAt: start, maturesAt: new Date("2026-12-11T00:00:00Z") };

  it("is zero before the start, pro rata mid-term and the whole return at or after maturity", () => {
    expect(accruedSoFar(position, new Date("2026-11-30T00:00:00Z"), 4).toFixed()).toBe("0");
    expect(accruedSoFar(position, new Date("2026-12-06T00:00:00Z"), 4).toFixed()).toBe("5");
    expect(accruedSoFar(position, new Date("2026-12-11T00:00:00Z"), 4).toFixed()).toBe("10");
    expect(accruedSoFar(position, new Date("2027-06-01T00:00:00Z"), 4).toFixed()).toBe("10");
  });

  it("is zero for a position with no end (copy trading)", () => {
    expect(accruedSoFar({ ...position, maturesAt: null }, new Date("2026-12-06T00:00:00Z"), 4).toFixed()).toBe("0");
  });
});

describe("copyPayout", () => {
  it("+5% then -2% at a 15% share pays p + 0.03p - 0.0045p", () => {
    const out = copyPayout("1000", ["5", "-2"], "15");
    expect(out.result.toFixed()).toBe("30");
    expect(out.share.toFixed()).toBe("4.5");
    expect(out.payout.toFixed()).toBe("1025.5"); // 1000 + 30 - 4.5
  });

  it("a loss has no platform share", () => {
    const out = copyPayout("1000", ["-10"], "15");
    expect(out.result.toFixed()).toBe("-100");
    expect(out.share.toFixed()).toBe("0");
    expect(out.payout.toFixed()).toBe("900");
  });

  it("a total loss pays 0 and the result is clamped at minus the principal", () => {
    const out = copyPayout("250", ["-60", "-70"], "15");
    expect(out.result.toFixed()).toBe("-250");
    expect(out.payout.toFixed()).toBe("0");
  });

  it("with no results pays the principal back", () => {
    expect(copyPayout("250", [], "15").payout.toFixed()).toBe("250");
  });

  it("rounds the result down to cents and the share down to cents", () => {
    const out = copyPayout("33.33", ["1.111"], "15");
    expect(out.result.toFixed()).toBe("0.37"); // 0.37029963 floors
    expect(out.share.toFixed()).toBe("0.05"); // 0.0555 floors
    expect(out.payout.toFixed()).toBe("33.65");
    // a negative result floors away from zero, never in the user's favour
    expect(copyPayout("33.33", ["-1.111"], "15").result.toFixed()).toBe("-0.38");
  });

  it("a zero profit share keeps the whole result", () => {
    expect(copyPayout("100", ["10"], "0").payout.toFixed()).toBe("110");
  });
});

describe("platform product gate", () => {
  it("demo is always allowed, real only in simulation mode", () => {
    expect(platformProductAllowed("DEMO")).toBe(true);
    expect(platformProductAllowed("REAL")).toBe(false);
    expect(() => assertPlatformProductAllowed("REAL")).toThrow(PLATFORM_PRODUCT_DEMO_ONLY);
    expect(() => assertPlatformProductAllowed("DEMO")).not.toThrow();
    vi.stubEnv("SIMULATION_MODE", "true");
    expect(platformProductAllowed("REAL")).toBe(true);
    expect(() => assertPlatformProductAllowed("REAL")).not.toThrow();
  });
});
