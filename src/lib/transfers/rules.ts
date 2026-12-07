import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { dec, requirePositive, type Amount } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { LIMITS } from "@/lib/transfers/labels";

/** Amount times price, with the ledger's wide decimal so nothing is rounded. The amount must be positive. */
export function usdValueOf(amount: Amount, priceUsd: Amount): Prisma.Decimal {
  return dec(requirePositive(amount)).times(dec(typeof priceUsd === "string" ? priceUsd : priceUsd.toFixed()));
}

export function assertDepositWithinLimits(usd: Prisma.Decimal): void {
  if (usd.lt(LIMITS.minDepositUsd)) throw new ValidationError("The minimum deposit is $10.00");
  if (usd.gt(LIMITS.maxDepositUsd)) throw new ValidationError("The maximum deposit is $500,000.00");
}

export function assertWithdrawalWithinLimits(usd: Prisma.Decimal): void {
  if (usd.lt(LIMITS.minWithdrawalUsd)) throw new ValidationError("The minimum withdrawal is $10.00");
}

// 32 symbols (no I or O, no 0 or 1), so a random byte maps evenly onto them.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A short code such as TRX-7K2M9QWD. Uniqueness is also enforced by the database. */
export function newCode(prefix: string): string {
  return `${prefix}-` + Array.from(randomBytes(8), (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

/** The short code shown in the Reference column of deposits and withdrawals. */
export const newReference = (): string => newCode("TRX");
