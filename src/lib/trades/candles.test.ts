import { describe, expect, it } from "vitest";
import { dec } from "@/lib/ledger/decimal";
import type { Candle } from "@/lib/markets/types";
import { firstTouch, priceAt, scanWindows } from "@/lib/trades/candles";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const c = (openTime: number, open: string, high = open, low = open, close = open): Candle => ({
  openTime, open: dec(open), high: dec(high), low: dec(low), close: dec(close),
});
const buy = { direction: "BUY" as const, takeProfit: dec("50500"), stopLoss: dec("49000") };
const sell = { direction: "SELL" as const, takeProfit: dec("49500"), stopLoss: dec("51000") };

describe("firstTouch", () => {
  it("finds a Buy take-profit by the candle high and returns the level itself", () => {
    const touch = firstTouch([c(T0, "50000"), c(T0 + 60_000, "50000", "50600", "49990")], buy);
    expect(touch).toEqual({ reason: "TAKE_PROFIT", price: dec("50500"), at: T0 + 60_000 });
  });

  it("finds a Buy stop-loss by the candle low", () => {
    expect(firstTouch([c(T0, "50000", "50100", "48900")], buy)).toMatchObject({ reason: "STOP_LOSS", at: T0 });
  });

  it("finds a Sell take-profit by the low and a Sell stop-loss by the high", () => {
    expect(firstTouch([c(T0, "50000", "50000", "49400")], sell)).toMatchObject({ reason: "TAKE_PROFIT" });
    expect(firstTouch([c(T0, "50000", "51000", "50000")], sell)).toMatchObject({ reason: "STOP_LOSS" });
  });

  it("lets the stop-loss win when both are touched inside one candle", () => {
    expect(firstTouch([c(T0, "50000", "50600", "48900")], buy)).toMatchObject({ reason: "STOP_LOSS", price: dec("49000") });
    expect(firstTouch([c(T0, "50000", "51000", "49400")], sell)).toMatchObject({ reason: "STOP_LOSS", price: dec("51000") });
  });

  it("takes the earliest touch even when the candles arrive out of order", () => {
    const late = c(T0 + 120_000, "50000", "50100", "48000");
    const early = c(T0 + 60_000, "50000", "50700", "49900");
    expect(firstTouch([late, early], buy)).toMatchObject({ reason: "TAKE_PROFIT", at: T0 + 60_000 });
  });

  it("returns null with no touch, no targets or no candles", () => {
    expect(firstTouch([c(T0, "50000", "50400", "49100")], buy)).toBeNull();
    expect(firstTouch([c(T0, "1", "99999", "0.0001")], { direction: "BUY", takeProfit: null, stopLoss: null })).toBeNull();
    expect(firstTouch([], buy)).toBeNull();
  });
});

describe("scanWindows", () => {
  it("uses 1-minute candles for whole minutes only", () => {
    expect(scanWindows(T0, T0 + 120_000)).toEqual([{ interval: "1m", start: T0, end: T0 + 120_000 }]);
  });

  it("uses 1-second candles for the partial minutes at both ends, skipping the second the trade opened in", () => {
    expect(scanWindows(T0 + 500, T0 + 150_000)).toEqual([
      { interval: "1s", start: T0 + 1_000, end: T0 + 60_000 },
      { interval: "1m", start: T0 + 60_000, end: T0 + 120_000 },
      { interval: "1s", start: T0 + 120_000, end: T0 + 150_000 },
    ]);
  });

  it("uses only 1-second candles inside one minute, and nothing for an empty range", () => {
    expect(scanWindows(T0 + 10_000, T0 + 50_400)).toEqual([{ interval: "1s", start: T0 + 10_000, end: T0 + 50_000 }]);
    expect(scanWindows(T0 + 10_000, T0 + 10_500)).toEqual([]);
    expect(scanWindows(T0 + 10_000, T0)).toEqual([]);
  });
});

describe("priceAt", () => {
  it("is the open of the candle that starts at the moment", () => {
    expect(priceAt([c(T0 - 1_000, "1", "1", "1", "2"), c(T0, "3", "4", "2", "3.5")], T0)?.toFixed()).toBe("3");
  });

  it("falls back to the close of the latest candle before the moment when that second had no trades", () => {
    expect(priceAt([c(T0 - 5_000, "1", "1", "1", "1.5"), c(T0 - 2_000, "2", "2", "2", "2.5"), c(T0 + 1_000, "9")], T0)?.toFixed()).toBe("2.5");
  });

  it("is null when nothing is known at or before the moment", () => {
    expect(priceAt([c(T0 + 1_000, "9")], T0)).toBeNull();
    expect(priceAt([], T0)).toBeNull();
  });
});
