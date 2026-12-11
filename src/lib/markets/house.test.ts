import { describe, expect, it } from "vitest";
import { dec } from "@/lib/ledger/decimal";
import { houseBase, houseCandles, housePrice, houseTicker } from "@/lib/markets/house";
import { INSTRUMENTS } from "../../../prisma/data/instruments";

const T0 = Date.parse("2026-12-07T10:00:00Z");

describe("houseBase", () => {
  it("has a base for every feedless instrument and none for a fed one", () => {
    for (const entry of INSTRUMENTS) {
      if (entry.feedSymbol) expect(houseBase(entry.symbol)).toBeNull();
      else expect(houseBase(entry.symbol)).not.toBeNull();
    }
  });

  it("anchors feedless forex on the catalog rate and commodities on their base price", () => {
    expect(houseBase("GBPUSD")?.toFixed()).toBe("1.297");
    expect(houseBase("JPYUSD")?.toFixed()).toBe("0.006");
    expect(houseBase("XAG")?.toFixed()).toBe("36.5");
    expect(houseBase("NG")?.toFixed()).toBe("2.85");
  });

  it("returns null for a symbol it does not know", () => {
    expect(houseBase("NOPE")).toBeNull();
  });
});

describe("housePrice", () => {
  it("is deterministic: the same second always gives the same price", () => {
    expect(housePrice(dec("100"), T0).eq(housePrice(dec("100"), T0))).toBe(true);
    expect(housePrice(dec("100"), T0 + 37_000).eq(housePrice(dec("100"), T0 + 37_000))).toBe(true);
  });

  it("stays within half a percent of the base and repeats every 120 seconds", () => {
    const base = dec("100");
    for (let second = 0; second < 240; second += 7) {
      const price = housePrice(base, T0 + second * 1000);
      expect(price.gte(dec("99.5"))).toBe(true);
      expect(price.lte(dec("100.5"))).toBe(true);
    }
    expect(housePrice(base, T0).eq(housePrice(base, T0 + 120_000))).toBe(true);
  });
});

describe("houseTicker", () => {
  it("quotes a positive price near the base with a small 24-hour change", () => {
    const ticker = houseTicker(dec("36.5"), T0);
    expect(ticker.price.gt(0)).toBe(true);
    expect(ticker.price.gte(dec("36.3175"))).toBe(true);
    expect(ticker.price.lte(dec("36.6825"))).toBe(true);
    expect(ticker.change24h).not.toBeNull();
    const change = Number(ticker.change24h?.toFixed());
    expect(change).toBeGreaterThanOrEqual(-1.01);
    expect(change).toBeLessThanOrEqual(1.01);
  });
});

describe("houseCandles", () => {
  it("makes one candle per interval step, each fully inside the window", () => {
    const candles = houseCandles(dec("100"), "1m", T0, T0 + 3 * 60_000);
    expect(candles.map((candle) => candle.openTime)).toEqual([T0, T0 + 60_000, T0 + 120_000]);
    for (const candle of candles) {
      expect(candle.high.gte(candle.low)).toBe(true);
      expect(candle.high.gte(candle.open)).toBe(true);
      expect(candle.low.lte(candle.close)).toBe(true);
    }
  });

  it("aligns candles to the interval grid", () => {
    const candles = houseCandles(dec("10"), "1m", T0 + 15_000, T0 + 120_000);
    expect(candles.map((candle) => candle.openTime)).toEqual([T0 + 60_000]);
  });

  it("makes a candle every second for the 1s interval, priced like the tickers", () => {
    const candles = houseCandles(dec("36.5"), "1s", T0, T0 + 5_000);
    expect(candles).toHaveLength(5);
    expect(candles[0].open.eq(housePrice(dec("36.5"), T0))).toBe(true);
    expect(candles[0].open.eq(houseCandles(dec("36.5"), "1s", T0, T0 + 5_000)[0].open)).toBe(true);
  });
});