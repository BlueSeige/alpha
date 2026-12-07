import { describe, expect, it } from "vitest";
import { formatPercent, formatPrice, formatRemaining, formatSignedUsd, pnlTone } from "@/lib/trades/format";

describe("formatRemaining", () => {
  it("shows minutes and seconds, hours, and days", () => {
    expect(formatRemaining(119_001)).toBe("02:00");
    expect(formatRemaining(61_000)).toBe("01:01");
    expect(formatRemaining(3_600_000)).toBe("1:00:00");
    expect(formatRemaining(86_400_000)).toBe("1d 00:00:00");
  });

  it("says the trade is settling once the time is up", () => {
    expect(formatRemaining(0)).toBe("Settling…");
    expect(formatRemaining(-5)).toBe("Settling…");
  });
});

describe("price and money formatting", () => {
  it("shows prices with sensible precision", () => {
    expect(formatPrice("50000")).toBe("$50,000.00");
    expect(formatPrice("1.0812")).toBe("$1.0812");
    expect(formatPrice("0.00000123")).toBe("$0.00000123");
    expect(formatPrice(null)).toBe("—");
    expect(formatPrice("abc")).toBe("—");
  });

  it("signs a profit or loss", () => {
    expect(formatSignedUsd("5")).toBe("+$5.00");
    expect(formatSignedUsd("-10.5")).toBe("-$10.50");
    expect(formatSignedUsd("0.3333")).toBe("+$0.3333");
    expect(formatSignedUsd("0")).toBe("$0.00");
    expect(formatSignedUsd(null)).toBe("—");
  });

  it("signs a 24h change and picks a colour", () => {
    expect(formatPercent("1.25")).toBe("+1.25%");
    expect(formatPercent("-0.8")).toBe("-0.80%");
    expect(formatPercent(null)).toBe("—");
    expect(pnlTone("1")).toBe("text-emerald-400");
    expect(pnlTone("-1")).toBe("text-destructive");
    expect(pnlTone("0")).toBe("text-muted-foreground");
  });
});
