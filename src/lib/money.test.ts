import { describe, expect, it } from "vitest";
import { formatMoney } from "@/lib/money";

describe("formatMoney", () => {
  it("shows exactly two decimals for balances and totals", () => {
    expect(formatMoney(0)).toBe("$0.00");
    expect(formatMoney(1.5)).toBe("$1.50");
    expect(formatMoney(49996.6971)).toBe("$49,996.70");
    expect(formatMoney(85786.863)).toBe("$85,786.86");
  });

  it("keeps up to four decimals for values under one, and for precise P&L", () => {
    expect(formatMoney(0.0123)).toBe("$0.0123");
    expect(formatMoney(0.5)).toBe("$0.50");
    expect(formatMoney(8197.8397, "USD", { precise: true })).toBe("$8,197.8397");
    expect(formatMoney(5, "USD", { precise: true })).toBe("$5.00");
  });

  it("uses the account currency", () => {
    expect(formatMoney(1.5, "EUR")).toBe("€1.50");
    expect(formatMoney(1.5, "GBP")).toBe("£1.50");
  });

  it("falls back to USD for an invalid currency code instead of throwing", () => {
    expect(formatMoney(2, "NOPE")).toBe("$2.00");
    expect(formatMoney(2, "")).toBe("$2.00");
  });

  it("formats negatives", () => {
    expect(formatMoney(-12.5)).toBe("-$12.50");
  });
});
