import type { Prisma } from "@/generated/prisma/client";
import { dec } from "@/lib/ledger/decimal";
import type { Direction } from "@/lib/trades/labels";
import type { SystemDecision, TradeWithInstrument } from "@/lib/trades/settle";

export type Touch = { reason: "TAKE_PROFIT" | "STOP_LOSS"; level: Prisma.Decimal };

/**
 * Whether one price crosses a trade's stop-loss or take-profit, touching the level counts. The stop-loss is checked first, so it
 * wins a tie (with a single price a trade can only cross one of them, because stop-loss < entry < take-profit for a Buy).
 */
export function simulatedTouch(input: {
  direction: Direction;
  takeProfit: Prisma.Decimal | null;
  stopLoss: Prisma.Decimal | null;
  price: Prisma.Decimal;
}): Touch | null {
  const { direction, takeProfit, stopLoss, price } = input;
  const buy = direction === "BUY";
  if (stopLoss && (buy ? price.lte(stopLoss) : price.gte(stopLoss))) return { reason: "STOP_LOSS", level: stopLoss };
  if (takeProfit && (buy ? price.gte(takeProfit) : price.lte(takeProfit))) return { reason: "TAKE_PROFIT", level: takeProfit };
  return null;
}

/**
 * Simulation mode's replacement for the candle logic: what the current admin price does to this trade. No feed, no grace wait.
 * A touch closes at the level, stamped min(now, expiresAt); an expired trade without a touch closes at the current price at its
 * expiry time; a trade whose instrument has no price stays open (and, once expired, is retried).
 */
export function resolveSimulatedClose(trade: TradeWithInstrument, now: Date): SystemDecision {
  const expired = now.getTime() >= trade.expiresAt.getTime();
  const raw = trade.instrument.price;
  if (raw === null || raw === undefined) return expired ? { kind: "unavailable", permanent: false } : { kind: "open" };
  const price = dec(raw);
  const touch = simulatedTouch({
    direction: trade.direction,
    takeProfit: trade.takeProfit ? dec(trade.takeProfit) : null,
    stopLoss: trade.stopLoss ? dec(trade.stopLoss) : null,
    price,
  });
  if (touch) return { kind: "close", reason: touch.reason, exitPrice: touch.level, at: expired ? trade.expiresAt : now };
  if (expired) return { kind: "close", reason: "EXPIRY", exitPrice: price, at: trade.expiresAt };
  return { kind: "open" };
}
