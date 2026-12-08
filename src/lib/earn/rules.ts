import type { Prisma } from "@/generated/prisma/client";
import { Dec, dec, ZERO, type Amount } from "@/lib/ledger/decimal";
import type { AccountMode } from "@/lib/mode";
import { ValidationError } from "@/lib/ledger/errors";
import { PLATFORM_PRODUCT_DEMO_ONLY } from "@/lib/earn/labels";
import { isSimulation } from "@/lib/simulation";

/**
 * Products whose return or strength is set by the platform (Signals now; Stake, Mining, Real Estate and Copy later) run on a
 * DEMO account always, and on a REAL account only while Simulation mode is on. This is the one function to change that rule.
 */
export function assertPlatformProductAllowed(mode: AccountMode): void {
  if (mode === "REAL" && !isSimulation()) throw new ValidationError(PLATFORM_PRODUCT_DEMO_ONLY);
}

export const platformProductAllowed = (mode: AccountMode): boolean => mode !== "REAL" || isSimulation();

/** The yield is rounded down to the asset's scale, never up. */
export function computeYield(principal: Amount, roiPct: Amount, scale: number): Prisma.Decimal {
  return dec(principal).times(dec(roiPct)).div(100).toDecimalPlaces(scale, Dec.ROUND_DOWN);
}

type Accruing = { principal: Amount; roiPct: Amount; startedAt: Date; maturesAt: Date | null };

/** What the return would be worth by `now`, pro rata by time. Display only: nothing is posted until maturity. */
export function accruedSoFar(position: Accruing, now: Date, scale: number): Prisma.Decimal {
  const total = computeYield(position.principal, position.roiPct, scale);
  if (!position.maturesAt) return ZERO;
  const span = position.maturesAt.getTime() - position.startedAt.getTime();
  if (span <= 0) return total;
  const elapsed = Math.min(Math.max(now.getTime() - position.startedAt.getTime(), 0), span);
  return total.times(elapsed).div(span).toDecimalPlaces(scale, Dec.ROUND_DOWN);
}

/** Copy results are applied to cents. */
const COPY_SCALE = 2;

export type CopyPayout = { result: Prisma.Decimal; share: Prisma.Decimal; payout: Prisma.Decimal };

/**
 * What stopping a copy pays: principal + result - platform share of any profit. `result` is principal x the sum of the results
 * (percent) rounded down to cents and never below -principal; the share is max(0, result) x profitSharePct rounded down to cents.
 * A total loss pays 0.
 */
export function copyPayout(principal: Amount, percents: Amount[], profitSharePct: Amount): CopyPayout {
  const p = dec(principal);
  const sum = percents.reduce<Prisma.Decimal>((total, percent) => total.plus(dec(percent)), ZERO);
  let result = p.times(sum).div(100).toDecimalPlaces(COPY_SCALE, Dec.ROUND_FLOOR);
  if (result.lt(p.neg())) result = p.neg();
  const share = result.gt(0) ? result.times(dec(profitSharePct)).div(100).toDecimalPlaces(COPY_SCALE, Dec.ROUND_DOWN) : ZERO;
  return { result, share, payout: p.plus(result).minus(share) };
}
