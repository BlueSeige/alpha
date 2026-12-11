import type { Prisma } from "@/generated/prisma/client";
import { Dec, ZERO, dec, toDecimal, type Amount } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { DURATIONS, LEVERAGE, type Direction, type DurationSeconds } from "@/lib/trades/labels";

/** The USD asset's scale. A P&L is posted to the ledger in USD, so it is rounded to this. */
export const USD_SCALE = 4;
const PRICE_DECIMALS = 18;

function positive(value: Amount, what: string): Prisma.Decimal {
  const decimal = toDecimal(value);
  if (!decimal.gt(0)) throw new ValidationError(`${what} must be greater than zero`);
  return decimal;
}

/**
 * stake × leverage × direction × (exit ÷ entry − 1), rounded toward zero at 4 decimals (never pays more profit or charges
 * more loss than the movement), then clamped so a loss is never more than the stake.
 */
export function computePnl(input: { stake: Amount; leverage: number; direction: Direction; entry: Amount; exit: Amount }): Prisma.Decimal {
  const stake = positive(input.stake, "The stake");
  const entry = positive(input.entry, "The entry price");
  const exit = positive(input.exit, "The exit price");
  const sign = input.direction === "BUY" ? 1 : -1;
  // Exact numerator first, one division last: dividing exit by entry first would round a repeating ratio and lose a unit.
  const rounded = dec(stake)
    .times(input.leverage)
    .times(sign)
    .times(dec(exit).minus(entry))
    .div(entry)
    .toDecimalPlaces(USD_SCALE, Dec.ROUND_DOWN);
  if (rounded.lt(dec(stake).neg())) return dec(stake).neg();
  return rounded.isZero() ? ZERO : rounded;
}

export function parseDirection(raw: string): Direction {
  if (raw === "BUY" || raw === "SELL") return raw;
  throw new ValidationError("Choose Buy or Sell");
}

export function parseLeverage(raw: string): number {
  if (!/^[1-9]\d{0,2}$/.test(raw)) throw new ValidationError("Leverage must be a whole number from 1 to 100");
  const value = Number(raw);
  if (value < LEVERAGE.min || value > LEVERAGE.max) throw new ValidationError("Leverage must be a whole number from 1 to 100");
  return value;
}

export function parseDuration(raw: string): DurationSeconds {
  const found = DURATIONS.find((seconds) => String(seconds) === raw);
  if (found === undefined) throw new ValidationError("Choose a duration");
  return found;
}

/** An optional price level. Empty means "not set". */
export function parseTarget(raw: string | undefined, what: "take-profit" | "stop-loss"): Prisma.Decimal | null {
  const text = raw?.trim() ?? "";
  if (!text) return null;
  const value = positive(text, `The ${what} price`);
  if (value.decimalPlaces() > PRICE_DECIMALS) throw new ValidationError(`The ${what} price has too many decimal places`);
  return value;
}

export function validateTargets(input: { direction: Direction; entry: Amount; takeProfit: Prisma.Decimal | null; stopLoss: Prisma.Decimal | null }): void {
  const entry = dec(toDecimal(input.entry));
  const { takeProfit, stopLoss } = input;
  if (input.direction === "BUY") {
    if (takeProfit && !takeProfit.gt(entry)) throw new ValidationError("For a Buy the take-profit must be above the entry price");
    if (stopLoss && !stopLoss.lt(entry)) throw new ValidationError("For a Buy the stop-loss must be below the entry price");
  } else {
    if (takeProfit && !takeProfit.lt(entry)) throw new ValidationError("For a Sell the take-profit must be below the entry price");
    if (stopLoss && !stopLoss.gt(entry)) throw new ValidationError("For a Sell the stop-loss must be above the entry price");
  }
}

/** Rounded up to a whole second, so a one-second candle starts exactly at the expiry moment. */
export function expiryOf(openedAt: Date, seconds: number): Date {
  return new Date(Math.ceil((openedAt.getTime() + seconds * 1000) / 1000) * 1000);
}

/** fromAmount × fromPriceUsd ÷ toPriceUsd, rounded down to the target asset's scale. */
export function convertAmount(fromAmount: Amount, fromPriceUsd: Amount, toPriceUsd: Amount, toScale: number): Prisma.Decimal {
  const usd = dec(positive(fromAmount, "The amount")).times(positive(fromPriceUsd, "The price"));
  return usd.div(positive(toPriceUsd, "The price")).toDecimalPlaces(toScale, Dec.ROUND_DOWN);
}

const PRICE_PLAIN = /^\d+(\.\d+)?$/;
const PRICE_LIMIT = dec("1000000000000000"); // 10^15

/** A price an administrator enters (Simulation mode): a plain decimal above zero, at most 18 decimal places, below 10^15. */
export function parsePrice(raw: string): Prisma.Decimal {
  const text = raw.trim();
  if (!PRICE_PLAIN.test(text) || !dec(text).gt(0)) throw new ValidationError("Enter a price greater than zero");
  const value = dec(text);
  if (value.decimalPlaces() > PRICE_DECIMALS) throw new ValidationError(`The price has too many decimal places (maximum ${PRICE_DECIMALS})`);
  if (value.gte(PRICE_LIMIT)) throw new ValidationError("The price is too large");
  return value;
}

/** A profit an admin adds to an open trade: a positive USD amount, at most 4 decimals, never above stake × leverage (a typo guard). */
export function parseProfit(raw: string, stake: Amount, leverage: number): Prisma.Decimal {
  const text = raw.trim();
  if (!text) throw new ValidationError("Enter the profit in USD");
  const value = toDecimal(text);
  if (value.decimalPlaces() > USD_SCALE) throw new ValidationError(`The profit has too many decimal places (maximum ${USD_SCALE})`);
  if (!value.gt(0)) throw new ValidationError("The profit must be greater than zero");
  const ceiling = dec(toDecimal(stake)).times(leverage);
  if (value.gt(ceiling)) throw new ValidationError(`A profit cannot be more than the stake times the leverage (${ceiling.toFixed()} USD)`);
  return value;
}

/** An admin's result: a signed USD amount, never below minus the stake, never above stake × leverage (a typo guard). */
export function parseResult(raw: string, stake: Amount, leverage: number): Prisma.Decimal {
  const text = raw.trim();
  if (!text) throw new ValidationError("Enter the result in USD");
  const value = toDecimal(text);
  if (value.decimalPlaces() > USD_SCALE) throw new ValidationError(`The result has too many decimal places (maximum ${USD_SCALE})`);
  const floor = dec(toDecimal(stake)).neg();
  if (value.lt(floor)) throw new ValidationError(`A loss cannot be more than the stake (${floor.neg().toFixed()} USD)`);
  const ceiling = dec(toDecimal(stake)).times(leverage);
  if (value.gt(ceiling)) throw new ValidationError(`A result cannot be more than the stake times the leverage (${ceiling.toFixed()} USD)`);
  return value.isZero() ? ZERO : value;
}
