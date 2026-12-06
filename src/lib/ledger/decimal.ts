import { Prisma } from "@/generated/prisma/client";
import { ValidationError } from "@/lib/ledger/errors";

export type Amount = string | Prisma.Decimal;

/**
 * Prisma.Decimal rounds the result of every operation (minus, plus, neg, abs ...) to 20 significant digits, but a balance
 * is numeric(38,18). All ledger arithmetic goes through this wider class so no amount is ever silently rounded.
 */
export const Dec = Prisma.Decimal.clone({ precision: 60 });
export const dec = (value: string | number | Prisma.Decimal) => new Dec(value);

export const ZERO = dec(0);
const PLAIN = /^-?\d+(\.\d+)?$/;
const LIMIT = new Prisma.Decimal("1e18");

/** Strings must be plain decimals: no exponents, separators or spaces. JS numbers are not accepted at all. */
export function toDecimal(value: Amount): Prisma.Decimal {
  let decimal: Prisma.Decimal;
  if (typeof value === "string") {
    if (!PLAIN.test(value)) throw new ValidationError(`Invalid amount "${value}"`);
    decimal = dec(value);
  } else {
    decimal = dec(value);
    if (!decimal.isFinite()) throw new ValidationError("Invalid amount");
  }
  if (decimal.abs().gte(LIMIT)) throw new ValidationError("Amount is too large");
  return decimal;
}

/** A signed, non-zero amount with no more decimal places than the asset allows. */
export function parseAmount(value: Amount, scale: number): Prisma.Decimal {
  const decimal = toDecimal(value);
  if (decimal.isZero()) throw new ValidationError("Amount must not be zero");
  if (decimal.decimalPlaces() > scale) {
    throw new ValidationError(`Amount has too many decimal places (maximum ${scale})`);
  }
  return decimal;
}

export function requirePositive(value: Amount): Prisma.Decimal {
  const decimal = toDecimal(value);
  if (!decimal.gt(0)) throw new ValidationError("Amount must be greater than zero");
  return decimal;
}
