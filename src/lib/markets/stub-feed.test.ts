import { describe, expect, it } from "vitest";
import { dec } from "@/lib/ledger/decimal";
import { createStubFeed, stubPrice } from "@/lib/markets/stub-feed";

const T0 = Date.parse("2026-12-07T10:00:00Z");

describe("stubPrice", () => {
  it("is a pure function of the symbol and the whole second", () => {
    expect(stubPrice("BTCUSDT", T0).eq(stubPrice("BTCUSDT", T0 + 999))).toBe(true);
    expect(stubPrice("BTCUSDT", T0).eq(stubPrice("BTCUSDT", T0 + 120_000))).toBe(true); // a 120-second cycle
    expect(stubPrice("BTCUSDT", T0).eq(stubPrice("BTCUSDT", T0 + 7_000))).toBe(false);
  });

  it("stays within 0.2% of the base and is positive for unknown symbols", () => {
    for (let s = 0; s < 120; s++) {
      const price = stubPrice("BTCUSDT", T0 + s * 1000);
      expect(price.gte(dec("49900")) && price.lte(dec("50100"))).toBe(true);
    }
    expect(stubPrice("SOMETHINGUSDT", T0).gt(0)).toBe(true);
  });
});

describe("createStubFeed", () => {
  it("answers tickers for every symbol it is asked for", async () => {
    const feed = createStubFeed(() => T0);
    const tickers = await feed.tickers(["BTCUSDT", "EURUSDT", "PAXGUSDT"]);
    expect(tickers.get("BTCUSDT")?.price.eq(stubPrice("BTCUSDT", T0))).toBe(true);
    expect(tickers.get("EURUSDT")?.price.lt(2)).toBe(true);
    expect(tickers.get("PAXGUSDT")?.change24h).not.toBeNull();
  });

  it("builds candles from the same prices, only closed ones", async () => {
    const feed = createStubFeed(() => T0 + 150_500);
    const minutes = await feed.candles("BTCUSDT", "1m", T0, T0 + 600_000);
    expect(minutes.map((c) => c.openTime)).toEqual([T0, T0 + 60_000]); // the third minute has not closed at +150.5s
    expect(minutes[0].open.eq(stubPrice("BTCUSDT", T0))).toBe(true);
    for (let s = 0; s < 60; s++) {
      const p = stubPrice("BTCUSDT", T0 + s * 1000);
      expect(minutes[0].high.gte(p) && minutes[0].low.lte(p)).toBe(true);
    }
    const seconds = await feed.candles("BTCUSDT", "1s", T0 + 120_000, T0 + 121_000);
    expect(seconds).toHaveLength(1);
    expect(seconds[0].open.eq(stubPrice("BTCUSDT", T0 + 120_000))).toBe(true);
  });
});
