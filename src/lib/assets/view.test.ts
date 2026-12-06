import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { activityLabel, splitPercentages } from "@/lib/assets/view";

const d = (value: string) => new Prisma.Decimal(value);

describe("splitPercentages", () => {
  it("returns whole numbers that sum to 100", () => {
    expect(splitPercentages(d("170"), d("830"))).toEqual({ crypto: 17, fiat: 83 });
    expect(splitPercentages(d("1"), d("2"))).toEqual({ crypto: 33, fiat: 67 });
    const odd = splitPercentages(d("1"), d("1"));
    expect(odd.crypto + odd.fiat).toBe(100);
  });
  it("handles an empty or one-sided portfolio", () => {
    expect(splitPercentages(d("0"), d("0"))).toEqual({ crypto: 0, fiat: 0 });
    expect(splitPercentages(d("50"), d("0"))).toEqual({ crypto: 100, fiat: 0 });
    expect(splitPercentages(d("0"), d("50"))).toEqual({ crypto: 0, fiat: 100 });
  });
});

describe("activityLabel", () => {
  it("names user-visible entries and hides the internal hold and release moves", () => {
    expect(activityLabel("DEPOSIT", d("1"))).toBe("Deposit");
    expect(activityLabel("WITHDRAWAL", d("-1"))).toBe("Withdrawal");
    expect(activityLabel("ADMIN_ADJUSTMENT", d("5"))).toBe("Balance credit");
    expect(activityLabel("ADMIN_ADJUSTMENT", d("-5"))).toBe("Balance debit");
    expect(activityLabel("DEMO_RESET", d("-5"))).toBe("Demo reset");
    expect(activityLabel("HOLD", d("-5"))).toBeNull();
    expect(activityLabel("RELEASE", d("5"))).toBeNull();
  });
});
