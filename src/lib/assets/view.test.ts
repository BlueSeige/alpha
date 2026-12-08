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
  it("names user-visible entries and hides the internal hold, release and trade-open moves", () => {
    expect(activityLabel("DEPOSIT", d("1"), "AVAILABLE")).toBe("Deposit");
    expect(activityLabel("WITHDRAWAL", d("-1"), "LOCKED")).toBe("Withdrawal");
    expect(activityLabel("ADMIN_ADJUSTMENT", d("5"), "AVAILABLE")).toBe("Balance credit");
    expect(activityLabel("ADMIN_ADJUSTMENT", d("-5"), "AVAILABLE")).toBe("Balance debit");
    expect(activityLabel("DEMO_RESET", d("-5"), "AVAILABLE")).toBe("Demo reset");
    expect(activityLabel("HOLD", d("-5"), "AVAILABLE")).toBeNull();
    expect(activityLabel("RELEASE", d("5"), "AVAILABLE")).toBeNull();
    expect(activityLabel("TRADE_OPEN", d("-5"), "AVAILABLE")).toBeNull();
    expect(activityLabel("TRADE_OPEN", d("5"), "LOCKED")).toBeNull();
  });

  it("shows the payout leg of a closed trade and both legs of a swap", () => {
    expect(activityLabel("TRADE_CLOSE", d("110"), "AVAILABLE")).toBe("Trade closed");
    expect(activityLabel("TRADE_CLOSE", d("-100"), "LOCKED")).toBeNull();
    expect(activityLabel("SWAP", d("-100"), "AVAILABLE")).toBe("Swap");
    expect(activityLabel("SWAP", d("0.002"), "AVAILABLE")).toBe("Swap");
  });
});

describe("activityLabel for the stage types", () => {
  it("labels each stage type on its AVAILABLE leg", () => {
    expect(activityLabel("SUBSCRIPTION", d("-49"), "AVAILABLE")).toBe("Subscription");
    expect(activityLabel("REFERRAL_COMMISSION", d("5"), "AVAILABLE")).toBe("Referral reward");
    expect(activityLabel("SIGNAL_PURCHASE", d("-20"), "AVAILABLE")).toBe("Signal purchase");
    expect(activityLabel("VAULT_LOCK", d("-1"), "AVAILABLE")).toBe("Moved to cold storage");
    expect(activityLabel("VAULT_UNLOCK", d("1"), "AVAILABLE")).toBe("Moved from cold storage");
    expect(activityLabel("EARN_OPEN", d("-1"), "AVAILABLE")).toBe("Earn subscription");
    expect(activityLabel("EARN_CLOSE", d("1"), "AVAILABLE")).toBe("Earn payout");
  });

  it("hides the LOCKED leg of every lock, unlock, earn and the whole subscription on the other bucket", () => {
    for (const type of ["VAULT_LOCK", "VAULT_UNLOCK", "EARN_OPEN", "EARN_CLOSE", "SUBSCRIPTION", "REFERRAL_COMMISSION", "SIGNAL_PURCHASE"] as const) {
      expect(activityLabel(type, d("1"), "LOCKED")).toBeNull();
    }
  });
});
