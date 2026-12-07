import type { Prisma } from "@/generated/prisma/client";
import { dec } from "@/lib/ledger/decimal";
import { INTERVAL_MS, type Candle, type PriceFeed, type Ticker } from "@/lib/markets/types";

// Base prices for the symbols the e2e tests use. Anything else gets a stable base derived from its name.
const BASE: Record<string, string> = {
  BTCUSDT: "50000", ETHUSDT: "2500", SOLUSDT: "150", XRPUSDT: "0.6", DOGEUSDT: "0.15", USDCUSDT: "1",
  EURUSDT: "1.08", GBPUSDT: "1.27", AUDUSDT: "0.66", PAXGUSDT: "2400",
};

function baseOf(symbol: string): string {
  if (BASE[symbol]) return BASE[symbol];
  let hash = 0;
  for (const char of symbol) hash = (hash * 31 + char.charCodeAt(0)) % 9000;
  return ((hash + 100) / 100).toFixed(2); // 1.00 to 90.99
}

/** A triangle wave in [-1, 1] with a 120-second period. */
function wave(second: number): number {
  const p = ((second % 120) + 120) % 120;
  return p < 60 ? (p - 30) / 30 : (90 - p) / 30;
}

/** Deterministic: the same symbol and second always give the same price, within ±0.2% of the base. */
export function stubPrice(symbol: string, ms: number): Prisma.Decimal {
  const second = Math.floor(ms / 1000);
  return dec(baseOf(symbol)).times(dec(1).plus(dec(wave(second)).times("0.002"))).toDecimalPlaces(8);
}

/** For development and e2e only (PRICE_FEED=stub, never in production). Candles come from the same prices as the tickers. */
export function createStubFeed(now: () => number = Date.now): PriceFeed {
  return {
    name: "stub",
    async tickers(symbols) {
      const at = now();
      const out = new Map<string, Ticker>();
      for (const symbol of symbols) {
        const price = stubPrice(symbol, at);
        const dayAgo = stubPrice(symbol, at - 86_400_000 + 37_000);
        out.set(symbol, { price, change24h: price.div(dayAgo).minus(1).times(100).toDecimalPlaces(3) });
      }
      return out;
    },
    async candles(symbol, interval, startMs, endMs) {
      const step = INTERVAL_MS[interval];
      const closedBy = Math.min(endMs, Math.floor(now() / 1000) * 1000);
      const out: Candle[] = [];
      for (let t = Math.ceil(startMs / step) * step; t + step <= closedBy; t += step) {
        let high = stubPrice(symbol, t);
        let low = high;
        for (let s = t + 1000; s < t + step; s += 1000) {
          const p = stubPrice(symbol, s);
          if (p.gt(high)) high = p;
          if (p.lt(low)) low = p;
        }
        out.push({ openTime: t, open: stubPrice(symbol, t), high, low, close: stubPrice(symbol, t + step - 1000) });
      }
      return out;
    },
  };
}
