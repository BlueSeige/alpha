import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/ledger/errors";
import { LIMITS, buyStepsFor, isMethod, isProvider } from "@/lib/transfers/labels";
import { assertDepositWithinLimits, assertWithdrawalWithinLimits, newReference, usdValueOf } from "@/lib/transfers/rules";

describe("usdValueOf", () => {
  it("multiplies without rounding away small amounts", () => {
    expect(usdValueOf("0.00018", "45000").toFixed()).toBe("8.1");
    expect(usdValueOf("100", "1").toFixed()).toBe("100");
  });
  it("refuses a zero or negative amount", () => {
    expect(() => usdValueOf("0", "1")).toThrow(ValidationError);
    expect(() => usdValueOf("-5", "1")).toThrow(ValidationError);
  });
});

describe("limits", () => {
  it("accepts the boundaries and refuses outside them", () => {
    expect(() => assertDepositWithinLimits(usdValueOf("10", "1"))).not.toThrow();
    expect(() => assertDepositWithinLimits(usdValueOf("500000", "1"))).not.toThrow();
    expect(() => assertDepositWithinLimits(usdValueOf("9.99", "1"))).toThrow(/minimum deposit is \$10\.00/);
    expect(() => assertDepositWithinLimits(usdValueOf("500000.01", "1"))).toThrow(/maximum deposit is \$500,000\.00/);
    expect(() => assertWithdrawalWithinLimits(usdValueOf("10", "1"))).not.toThrow();
    expect(() => assertWithdrawalWithinLimits(usdValueOf("0.0001", "45000"))).toThrow(/minimum withdrawal is \$10\.00/);
    expect(LIMITS.minWithdrawalUsd).toBe("10");
  });
});

describe("newReference", () => {
  it("looks like TRX- plus 8 unambiguous characters and differs each time", () => {
    const refs = new Set(Array.from({ length: 200 }, newReference));
    expect(refs.size).toBe(200);
    for (const ref of refs) expect(ref).toMatch(/^TRX-[A-HJ-NP-Z2-9]{8}$/);
  });
});

describe("lookups", () => {
  it("knows its methods and providers, and does not treat inherited keys as valid", () => {
    expect(isMethod("CRYPTO")).toBe(true);
    expect(isMethod("GIFT_CARD")).toBe(false);
    expect(isProvider("PAYBIS")).toBe(true);
    expect(isProvider("toString")).toBe(false);
    expect(buyStepsFor("CHANGELLY")[0]).toBe("Go to Changelly.com/buy");
    expect(buyStepsFor("PAYBIS")).toHaveLength(5);
  });
});
