import type { Prisma } from "@/generated/prisma/client";
import type { Candle, Interval } from "@/lib/markets/types";
import type { Direction } from "@/lib/trades/labels";

export type Touch = { reason: "TAKE_PROFIT" | "STOP_LOSS"; price: Prisma.Decimal; at: number };
type Targets = { direction: Direction; takeProfit: Prisma.Decimal | null; stopLoss: Prisma.Decimal | null };

/**
 * The first candle in which the price reached the take-profit or the stop-loss. Inside one candle the order of the high and
 * the low is unknown, so when both levels fall in the same candle the stop-loss wins. The exit price is the level itself.
 */
export function firstTouch(candles: Candle[], targets: Targets): Touch | null {
  const { direction, takeProfit, stopLoss } = targets;
  if (!takeProfit && !stopLoss) return null;
  for (const candle of [...candles].sort((a, b) => a.openTime - b.openTime)) {
    const stopHit = stopLoss !== null && (direction === "BUY" ? candle.low.lte(stopLoss) : candle.high.gte(stopLoss));
    if (stopHit) return { reason: "STOP_LOSS", price: stopLoss, at: candle.openTime };
    const profitHit = takeProfit !== null && (direction === "BUY" ? candle.high.gte(takeProfit) : candle.low.lte(takeProfit));
    if (profitHit) return { reason: "TAKE_PROFIT", price: takeProfit, at: candle.openTime };
  }
  return null;
}

export type ScanWindow = { interval: Interval; start: number; end: number };

/**
 * Splits [from, to) for scanning: whole minutes with 1-minute candles, the partial minutes at both ends with 1-second candles.
 * The second the trade opened in is skipped (its candle holds trades from before the opening), and the end is cut to a whole
 * second so only closed candles are asked for.
 */
export function scanWindows(fromMs: number, toMs: number): ScanWindow[] {
  const from = Math.ceil(fromMs / 1000) * 1000;
  const to = Math.floor(toMs / 1000) * 1000;
  if (to <= from) return [];
  const firstMinute = Math.ceil(from / 60_000) * 60_000;
  const lastMinute = Math.floor(to / 60_000) * 60_000;
  if (lastMinute <= firstMinute) return [{ interval: "1s", start: from, end: to }];
  const windows: ScanWindow[] = [];
  if (from < firstMinute) windows.push({ interval: "1s", start: from, end: firstMinute });
  windows.push({ interval: "1m", start: firstMinute, end: lastMinute });
  if (lastMinute < to) windows.push({ interval: "1s", start: lastMinute, end: to });
  return windows;
}

/**
 * The price at a moment: the open of the candle starting exactly then, otherwise (no trade in that second) the close of the
 * latest candle before it. Null when nothing at or before the moment is known: the caller must not guess.
 */
export function priceAt(candles: Candle[], atMs: number): Prisma.Decimal | null {
  const exact = candles.find((candle) => candle.openTime === atMs);
  if (exact) return exact.open;
  const before = candles.filter((candle) => candle.openTime < atMs).sort((a, b) => b.openTime - a.openTime)[0];
  return before ? before.close : null;
}
