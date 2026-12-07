import { dec } from "@/lib/ledger/decimal";
import { FeedError, INTERVAL_MS, type Candle, type Interval, type PriceFeed, type Ticker } from "@/lib/markets/types";

export type FakeFeed = PriceFeed & {
  /** Last price by feed symbol, as a decimal string. A symbol without a price is "not listed". */
  prices: Map<string, string>;
  failTickers: boolean;
  failCandles: boolean;
  tickerCalls: number;
  candleCalls: number;
  candle(symbol: string, interval: Interval, openTime: number, open: string, high?: string, low?: string, close?: string): void;
  flat(symbol: string, interval: Interval, startMs: number, endMs: number, price: string): void;
};

/** An in-memory feed the tests control. A new one per test, so the price service's cache never leaks between tests. */
export function createFakeFeed(): FakeFeed {
  const store = new Map<string, Map<number, Candle>>();
  const feed: FakeFeed = {
    name: "test",
    prices: new Map(),
    failTickers: false,
    failCandles: false,
    tickerCalls: 0,
    candleCalls: 0,
    async tickers(symbols) {
      feed.tickerCalls += 1;
      if (feed.failTickers) throw new FeedError("fake feed is down");
      const out = new Map<string, Ticker>();
      for (const symbol of symbols) {
        const price = feed.prices.get(symbol);
        if (price) out.set(symbol, { price: dec(price), change24h: dec("1.5") });
      }
      return out;
    },
    async candles(symbol, interval, startMs, endMs) {
      feed.candleCalls += 1;
      if (feed.failCandles) throw new FeedError("fake candles are down");
      const step = INTERVAL_MS[interval];
      return [...(store.get(`${symbol}:${interval}`)?.values() ?? [])]
        .filter((candle) => candle.openTime >= startMs && candle.openTime + step <= endMs)
        .sort((a, b) => a.openTime - b.openTime);
    },
    candle(symbol, interval, openTime, open, high = open, low = open, close = open) {
      const key = `${symbol}:${interval}`;
      const rows = store.get(key) ?? new Map<number, Candle>();
      rows.set(openTime, { openTime, open: dec(open), high: dec(high), low: dec(low), close: dec(close) });
      store.set(key, rows);
    },
    flat(symbol, interval, startMs, endMs, price) {
      for (let t = startMs; t < endMs; t += INTERVAL_MS[interval]) feed.candle(symbol, interval, t, price);
    },
  };
  return feed;
}
