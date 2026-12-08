import type { Asset, EarnPosition, EarnProduct, Prisma, PrismaClient } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit";
import { POSITION_CLOSED } from "@/lib/earn/labels";
import { computeYield } from "@/lib/earn/rules";
import { dec } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post, type Leg } from "@/lib/ledger/post";

type Tx = Prisma.TransactionClient;
export type PositionWithProduct = EarnPosition & { asset: Asset; product: EarnProduct };

const TX = { maxWait: 10_000, timeout: 20_000 };
const LAZY_LIMIT = 25;

export type CloseOutcome = {
  payout: Prisma.Decimal;
  pnl: Prisma.Decimal;
  /** The administrator, or null when the system closes the position at maturity. */
  closedBy: string | null;
  /** The ledger actor when it differs from `closedBy` (a user stopping their own copy: closedBy stays null, the actor is the user). */
  actorId?: string | null;
  reason: string;
  at: Date;
};

/**
 * The only code that closes a position. The UPDATE matches an ACTIVE row only, so of any number of simultaneous closes exactly one
 * gets past it; the others throw and their whole transaction rolls back. The posting: LOCKED loses the principal and AVAILABLE gains
 * the payout. A total loss pays 0 and posts no AVAILABLE leg (the ledger refuses a zero amount).
 */
export async function closeInTx(tx: Tx, position: PositionWithProduct, outcome: CloseOutcome): Promise<void> {
  const claimed = await tx.earnPosition.updateMany({
    where: { id: position.id, status: "ACTIVE" },
    data: { status: "CLOSED", closedAt: outcome.at, closedBy: outcome.closedBy, payout: outcome.payout, pnl: outcome.pnl },
  });
  if (claimed.count === 0) throw new ValidationError(POSITION_CLOSED);
  const principal = dec(position.principal);
  const legs: Leg[] = [{ accountId: position.accountId, symbol: position.asset.symbol, bucket: "LOCKED", amount: principal.neg() }];
  if (outcome.payout.gt(0)) legs.push({ accountId: position.accountId, symbol: position.asset.symbol, bucket: "AVAILABLE", amount: outcome.payout });
  await post(tx, {
    legs,
    type: "EARN_CLOSE",
    actorId: outcome.actorId !== undefined ? outcome.actorId : outcome.closedBy,
    reason: outcome.reason,
    reference: position.reference,
    idempotencyKey: `earn:${position.id}:close`,
  });
}

export type SettleResult = { checked: number; settled: number; skipped: number; failed: number };

/** Pays one matured position: principal plus floor(principal x roi / 100). Notification and audit in the same transaction. */
async function settleOne(db: PrismaClient, position: PositionWithProduct, now: Date): Promise<boolean> {
  const yieldAmount = computeYield(position.principal, position.roiPct, position.asset.scale);
  const payout = dec(position.principal).plus(yieldAmount);
  const symbol = position.asset.symbol;
  await db.$transaction(async (tx) => {
    await closeInTx(tx, position, { payout, pnl: yieldAmount, closedBy: null, reason: `${position.product.name} matured`, at: now });
    await tx.notification.create({
      data: {
        userId: position.userId,
        title: `Your ${position.product.name} position matured`,
        body: `${position.reference}: ${dec(position.principal).toFixed()} ${symbol} and a return of ${yieldAmount.toFixed()} ${symbol} were paid to your available balance.`,
        popup: false,
        createdBy: "system",
      },
    });
    await writeAudit(tx, {
      actorId: null, action: "earn.mature", targetType: "EarnPosition", targetId: position.id, userId: position.userId,
      meta: { reference: position.reference, principal: dec(position.principal).toFixed(), yield: yieldAmount.toFixed(), payout: payout.toFixed(), asset: symbol },
    });
  }, TX);
  return true;
}

/**
 * Pays every ACTIVE position whose end has passed, oldest first, `limit` at a time. Each one has its own transaction, so one
 * failure never blocks the others; a position another caller closed first counts as skipped. This runs from the daily cron route
 * and lazily from the Earn pages and the dashboard; it never checks Simulation mode, because a matured position is the user's money.
 */
export async function settleMatured(db: PrismaClient, opts: { userId?: string; limit?: number; now?: Date } = {}): Promise<SettleResult> {
  const now = opts.now ?? new Date();
  const due = await db.earnPosition.findMany({
    where: { status: "ACTIVE", maturesAt: { lte: now }, ...(opts.userId ? { userId: opts.userId } : {}) },
    orderBy: [{ maturesAt: "asc" }, { id: "asc" }],
    take: opts.limit ?? 100,
    include: { asset: true, product: true },
  });
  const result: SettleResult = { checked: due.length, settled: 0, skipped: 0, failed: 0 };
  for (const position of due) {
    try {
      await settleOne(db, position, now);
      result.settled += 1;
    } catch (error) {
      if (error instanceof ValidationError && error.message === POSITION_CLOSED) result.skipped += 1;
      else {
        result.failed += 1;
        console.error("[earn] could not settle position", position.id, error);
      }
    }
  }
  return result;
}

/** Called on page loads: settles this user's matured positions. Never throws. Returns how many were paid. */
export async function settleEarnLazily(db: PrismaClient, userId: string): Promise<number> {
  try {
    return (await settleMatured(db, { userId, limit: LAZY_LIMIT })).settled;
  } catch (error) {
    console.error("[earn] lazy settlement failed", error);
    return 0;
  }
}
