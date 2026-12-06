import { describe, expect, it } from "vitest";
import { formatMoney } from "@/lib/money";

describe("formatMoney", () => {
  it("shows two decimals for round amounts and up to four for precise ones", () => {
    expect(formatMoney(0)).toBe("$0.00");
    expect(formatMoney(1.5)).toBe("$1.50");
    expect(formatMoney(49996.6971)).toBe("$49,996.6971");
    expect(formatMoney(8197.8397)).toBe("$8,197.8397");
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
