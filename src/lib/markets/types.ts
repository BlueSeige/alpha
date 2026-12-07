import type { Prisma } from "@/generated/prisma/client";

export type Interval = "1s" | "1m";
export const INTERVAL_MS: Record<Interval, number> = { "1s": 1_000, "1m": 60_000 };

/** The last traded price and the 24-hour change in percent, as the feed quotes the symbol. */
export type Ticker = { price: Prisma.Decimal; change24h: Prisma.Decimal | null };

/** One closed candle. `openTime` is epoch milliseconds. */
export type Candle = { openTime: number; open: Prisma.Decimal; high: Prisma.Decimal; low: Prisma.Decimal; close: Prisma.Decimal };

export interface PriceFeed {
  readonly name: "binance" | "stub" | "test" | "simulation";
  /** Tickers by feed symbol. A symbol the feed does not know is absent. Throws FeedError when the feed cannot be read at all. */
  tickers(symbols: string[]): Promise<Map<string, Ticker>>;
  /** Every candle whose open time is in [startMs, endMs) and which has closed by endMs, oldest first. Throws FeedError when unreadable. */
  candles(symbol: string, interval: Interval, startMs: number, endMs: number): Promise<Candle[]>;
}

/** The feed could not be read or answered nonsense. Never shown to a user as is. */
export class FeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeedError";
  }
}
