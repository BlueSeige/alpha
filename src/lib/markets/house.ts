import type { Prisma } from "@/generated/prisma/client";
import { dec } from "@/lib/ledger/decimal";
import { INTERVAL_MS, type Candle, type Interval, type Ticker } from "@/lib/markets/types";
import { CATALOG } from "../../../prisma/data/assets";
import { INSTRUMENTS } from "../../../prisma/data/instruments";

const AMPLITUDE = "0.005";

/** Anchor price of every feedless instrument: the catalog rate of its asset, or the entry's base price. */
const BASES = new Map<string, Prisma.Decimal>();
for (const entry of INSTRUMENTS) {
  if (entry.feedSymbol) continue;
  const base = entry.basePrice ?? CATALOG.find((asset) => asset.symbol === entry.assetSymbol)?.priceUsd;
  if (base) BASES.set(entry.symbol, dec(base));
}

export function houseBase(symbol: string): Prisma.Decimal | null {
  return BASES.get(symbol) ?? null;
}

/** A triangle wave in [-1, 1] with a 120-second period, like the stub feed's. */
function wave(second: number): number {
  const p = ((second % 120) + 120) % 120;
  return p < 60 ? (p - 30) / 30 : (90 - p) / 30;
}

/** Deterministic: the same base and second always give the same price, within ±0.5% of the base. */
export function housePrice(base: Prisma.Decimal, ms: number): Prisma.Decimal {
  const second = Math.floor(ms / 1000);
  return base.times(dec(1).plus(dec(wave(second)).times(AMPLITUDE))).toDecimalPlaces(8);
}

export function houseTicker(base: Prisma.Decimal, ms: number): Ticker {
  const price = housePrice(base, ms);
  const dayAgo = housePrice(base, ms - 86_400_000 + 37_000);
  return { price, change24h: price.div(dayAgo).minus(1).times(100).toDecimalPlaces(3) };
}

/** Candles from the same prices as the tickers, every candle fully inside [startMs, endMs]. */
export function houseCandles(base: Prisma.Decimal, interval: Interval, startMs: number, endMs: number): Candle[] {
  const step = INTERVAL_MS[interval];
  const out: Candle[] = [];
  for (let t = Math.ceil(startMs / step) * step; t + step <= endMs; t += step) {
    let high = housePrice(base, t);
    let low = high;
    for (let s = t + 1000; s < t + step; s += 1000) {
      const p = housePrice(base, s);
      if (p.gt(high)) high = p;
      if (p.lt(low)) low = p;
    }
    out.push({ openTime: t, open: housePrice(base, t), high, low, close: housePrice(base, t + step - 1000) });
  }
  return out;
}