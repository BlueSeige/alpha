import { describe, expect, it } from "vitest";
import { dec } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import {
  computePnl, convertAmount, expiryOf, parseDirection, parseDuration, parseLeverage, parsePrice, parseProfit, parseResult, parseTarget, validateTargets,
} from "@/lib/trades/math";

const pnl = (direction: "BUY" | "SELL", entry: string, exit: string, stake = "100", leverage = 5) =>
  computePnl({ stake, leverage, direction, entry, exit }).toFixed();

describe("computePnl", () => {
  it("follows the price for a Buy and against it for a Sell", () => {
    expect(pnl("BUY", "50000", "51000")).toBe("10");
    expect(pnl("SELL", "50000", "51000")).toBe("-10");
    expect(pnl("SELL", "50000", "49000")).toBe("10");
    expect(pnl("BUY", "50000", "49000")).toBe("-10");
  });

  it("is exactly zero (never minus zero) when the price did not move", () => {
    expect(pnl("BUY", "50000", "50000")).toBe("0");
    expect(pnl("SELL", "1.08", "1.08")).toBe("0");
  });

  it("caps a loss at the stake, at 100x and beyond", () => {
    expect(pnl("BUY", "50000", "49000", "100", 100)).toBe("-100");
    expect(pnl("SELL", "50000", "75000", "100", 100)).toBe("-100");
    expect(pnl("BUY", "50000", "49500", "100", 100)).toBe("-100"); // exactly -1%: -100
    expect(pnl("BUY", "50000", "49750", "100", 100)).toBe("-50");
  });

  it("does not cap a profit", () => {
    expect(pnl("BUY", "50000", "75000", "100", 100)).toBe("5000");
  });

  it("rounds toward zero at 4 decimals and works with tiny prices", () => {
    expect(pnl("BUY", "0.000001", "0.0000011", "1", 3)).toBe("0.3");
    expect(pnl("BUY", "3", "4", "1", 1)).toBe("0.3333");
    expect(pnl("BUY", "3", "2", "1", 1)).toBe("-0.3333");
    expect(pnl("BUY", "50000", "50000.0001", "1", 1)).toBe("0");
  });

  it("is exact when the P&L is a whole value but exit/entry repeats (single final division)", () => {
    expect(pnl("BUY", "3", "4", "3", 1)).toBe("1");
    expect(pnl("BUY", "3", "4", "30", 1)).toBe("10");
    expect(pnl("SELL", "3", "2", "3", 1)).toBe("1");
    expect(pnl("BUY", "3", "2", "3", 1)).toBe("-1");
    expect(pnl("BUY", "3", "4", "3", 3)).toBe("3");
  });

  it("refuses a zero or negative price or stake", () => {
    expect(() => pnl("BUY", "0", "1")).toThrow(ValidationError);
    expect(() => pnl("BUY", "1", "-1")).toThrow(ValidationError);
    expect(() => pnl("BUY", "1", "2", "0")).toThrow(ValidationError);
  });
});

describe("form input parsing", () => {
  it("accepts only BUY or SELL", () => {
    expect(parseDirection("BUY")).toBe("BUY");
    expect(parseDirection("SELL")).toBe("SELL");
    for (const bad of ["buy", "HOLD", "", " BUY"]) expect(() => parseDirection(bad)).toThrow("Choose Buy or Sell");
  });

  it("accepts whole leverage from 1 to 100 only", () => {
    expect(parseLeverage("1")).toBe(1);
    expect(parseLeverage("100")).toBe(100);
    for (const bad of ["0", "101", "5.5", "-5", "1e2", "abc", "", "0005"]) {
      expect(() => parseLeverage(bad), bad).toThrow("Leverage must be a whole number from 1 to 100");
    }
  });

  it("accepts the five durations only", () => {
    expect(parseDuration("120")).toBe(120);
    expect(parseDuration("86400")).toBe(86400);
    for (const bad of ["61", "0", "", "600.0", "3600s"]) expect(() => parseDuration(bad), bad).toThrow("Choose a duration");
  });

  it("reads an optional take-profit or stop-loss price", () => {
    expect(parseTarget(undefined, "take-profit")).toBeNull();
    expect(parseTarget("  ", "stop-loss")).toBeNull();
    expect(parseTarget("51000.5", "take-profit")?.toFixed()).toBe("51000.5");
    expect(() => parseTarget("0", "take-profit")).toThrow("The take-profit price must be greater than zero");
    expect(() => parseTarget("abc", "stop-loss")).toThrow(ValidationError);
    expect(() => parseTarget("1." + "1".repeat(19), "stop-loss")).toThrow("The stop-loss price has too many decimal places");
  });
});

describe("validateTargets", () => {
  const check = (direction: "BUY" | "SELL", tp: string | null, sl: string | null) =>
    validateTargets({ direction, entry: "100", takeProfit: tp === null ? null : dec(tp), stopLoss: sl === null ? null : dec(sl) });

  it("wants the take-profit above and the stop-loss below the entry for a Buy", () => {
    expect(() => check("BUY", "110", "90")).not.toThrow();
    expect(() => check("BUY", "100", null)).toThrow("For a Buy the take-profit must be above the entry price");
    expect(() => check("BUY", null, "100")).toThrow("For a Buy the stop-loss must be below the entry price");
  });

  it("wants the take-profit below and the stop-loss above the entry for a Sell", () => {
    expect(() => check("SELL", "90", "110")).not.toThrow();
    expect(() => check("SELL", "110", null)).toThrow("For a Sell the take-profit must be below the entry price");
    expect(() => check("SELL", null, "90")).toThrow("For a Sell the stop-loss must be above the entry price");
  });

  it("allows neither", () => {
    expect(() => check("BUY", null, null)).not.toThrow();
  });
});

describe("expiryOf", () => {
  it("adds the duration and rounds up to a whole second", () => {
    expect(expiryOf(new Date("2026-12-07T10:00:00.000Z"), 120).toISOString()).toBe("2026-12-07T10:02:00.000Z");
    expect(expiryOf(new Date("2026-12-07T10:00:00.001Z"), 120).toISOString()).toBe("2026-12-07T10:02:01.000Z");
    expect(expiryOf(new Date("2026-12-07T10:00:00.999Z"), 86400).toISOString()).toBe("2026-12-08T10:00:01.000Z");
  });
});

describe("convertAmount", () => {
  it("converts at the two USD prices and rounds down to the target scale", () => {
    expect(convertAmount("100", "1", "50000", 8).toFixed()).toBe("0.002");
    expect(convertAmount("100", "1", "30000", 8).toFixed()).toBe("0.00333333");
    expect(convertAmount("0.01", "45000", "1", 4).toFixed()).toBe("450");
    expect(convertAmount("1", "1", "3", 4).toFixed()).toBe("0.3333");
  });

  it("rounds dust down to zero rather than up", () => {
    expect(convertAmount("0.00000001", "1", "50000", 8).toFixed()).toBe("0");
  });
});

describe("parseResult", () => {
  it("accepts a signed USD amount between minus the stake and the stake times the leverage", () => {
    expect(parseResult("25", "100", 5).toFixed()).toBe("25");
    expect(parseResult("-100", "100", 5).toFixed()).toBe("-100");
    expect(parseResult("500", "100", 5).toFixed()).toBe("500");
    expect(parseResult("-0", "100", 5).toFixed()).toBe("0");
  });

  it("refuses a loss above the stake, a result above stake times leverage, too many decimals and junk", () => {
    expect(() => parseResult("-100.01", "100", 5)).toThrow("A loss cannot be more than the stake (100 USD)");
    expect(() => parseResult("500.01", "100", 5)).toThrow("A result cannot be more than the stake times the leverage (500 USD)");
    expect(() => parseResult("1.00001", "100", 5)).toThrow("The result has too many decimal places (maximum 4)");
    expect(() => parseResult("", "100", 5)).toThrow("Enter the result in USD");
    expect(() => parseResult("1e3", "100", 5)).toThrow(ValidationError);
  });
});

describe("parseProfit", () => {
  it("accepts a positive USD amount up to the stake times the leverage", () => {
    expect(parseProfit("25", "100", 5).toFixed()).toBe("25");
    expect(parseProfit(" 12.50 ", "100", 5).toFixed()).toBe("12.5");
    expect(parseProfit("500", "100", 5).toFixed()).toBe("500"); // exactly the cap is allowed
  });

  it("refuses zero, a negative amount, an amount above the cap, too many decimals and junk", () => {
    expect(() => parseProfit("0", "100", 5)).toThrow("The profit must be greater than zero");
    expect(() => parseProfit("-5", "100", 5)).toThrow("The profit must be greater than zero");
    expect(() => parseProfit("500.01", "100", 5)).toThrow("A profit cannot be more than the stake times the leverage (500 USD)");
    expect(() => parseProfit("1.00001", "100", 5)).toThrow("The profit has too many decimal places (maximum 4)");
    expect(() => parseProfit("", "100", 5)).toThrow("Enter the profit in USD");
    expect(() => parseProfit("1e3", "100", 5)).toThrow(ValidationError);
    expect(() => parseProfit("abc", "100", 5)).toThrow(ValidationError);
  });
});

describe("parsePrice", () => {
  it("parsePrice accepts plain positive decimals", () => {
    expect(parsePrice("50000").toFixed()).toBe("50000");
    expect(parsePrice(" 0.5 ").toFixed()).toBe("0.5");
    expect(parsePrice("0.000000000000000001").toFixed()).toBe("0.000000000000000001");
    expect(parsePrice("999999999999999.999999999999999999").toFixed()).toBe("999999999999999.999999999999999999");
  });

  it.each(["", "  ", "abc", "1e5", "-1", "+1", "0", "0.0", "1.", ".5", "1,5", "1 000", "NaN", "Infinity"])("parsePrice refuses %j", (raw) => {
    expect(() => parsePrice(raw)).toThrow(new ValidationError("Enter a price greater than zero"));
  });

  it("parsePrice refuses 19 decimals and 10^15", () => {
    expect(() => parsePrice("1.0000000000000000001")).toThrow(new ValidationError("The price has too many decimal places (maximum 18)"));
    expect(() => parsePrice("1000000000000000")).toThrow(new ValidationError("The price is too large"));
    expect(() => parsePrice("99999999999999999999")).toThrow(new ValidationError("The price is too large"));
  });
});
