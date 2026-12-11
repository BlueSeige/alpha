import { describe, expect, it } from "vitest";
import { dec } from "@/lib/ledger/decimal";
import { instrumentCandles, isFresh, toInstrumentQuote } from "@/lib/markets/prices";
import { FeedError } from "@/lib/markets/types";
import { createFakeFeed } from "@/test/fake-feed";

const now = new Date("2026-12-07T10:00:00Z");

describe("isFresh", () => {
  it("accepts a price read at most 15 seconds ago", () => {
    expect(isFresh(new Date(now.getTime() - 15_000), now)).toBe(true);
    expect(isFresh(new Date(now.getTime() - 15_001), now)).toBe(false);
    expect(isFresh(null, now)).toBe(false);
  });
});

describe("toInstrumentQuote", () => {
  it("passes a direct quote through", () => {
    const ticker = { price: dec("1.08"), change24h: dec("0.5") };
    expect(toInstrumentQuote(ticker, false)).toBe(ticker);
  });

  it("inverts a quote given as units per USD, including its 24h change", () => {
    const inverted = toInstrumentQuote({ price: dec("150"), change24h: dec("25") }, true);
    expect(inverted.price.toFixed()).toBe("0.006666666666666667");
    expect(inverted.change24h?.toFixed()).toBe("-20");
    expect(toInstrumentQuote({ price: dec("2"), change24h: dec("-100") }, true).change24h).toBeNull();
  });
});

describe("instrumentCandles", () => {
  it("swaps and inverts the high and the low for an inverted instrument", async () => {
    const feed = createFakeFeed();
    feed.candle("USDTJPY", "1m", now.getTime(), "150", "160", "125", "155");
    const [candle] = await instrumentCandles(feed, { symbol: "JPYUSD", feedSymbol: "USDTJPY", invert: true }, "1m", now.getTime(), now.getTime() + 60_000);
    expect(candle.high.toFixed()).toBe("0.008");
    expect(candle.low.toFixed()).toBe("0.00625");
    expect(candle.open.toFixed()).toBe("0.006666666666666667");
  });

  it("quotes a feedless instrument with the platform's own generator", async () => {
    const candles = await instrumentCandles(createFakeFeed(), { symbol: "XAG", feedSymbol: null, invert: false }, "1m", now.getTime(), now.getTime() + 120_000);
    expect(candles).toHaveLength(2);
    for (const candle of candles) {
      expect(candle.high.gte(dec("36.3175"))).toBe(true);
      expect(candle.low.lte(dec("36.6825"))).toBe(true);
    }
  });

  it("refuses a feedless instrument with no price generator", async () => {
    await expect(instrumentCandles(createFakeFeed(), { symbol: "NOPE", feedSymbol: null, invert: false }, "1m", 0, 60_000)).rejects.toThrow(FeedError);
  });
});
