import { Prisma, type PrismaClient, type Trade } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { assertCanTrade } from "@/lib/admin/restrictions";
import { getAsset } from "@/lib/catalog";
import { dec, parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import { quoteForFill } from "@/lib/markets/prices";
import type { PriceFeed } from "@/lib/markets/types";
import type { AccountMode } from "@/lib/mode";
import { MAX_OPEN_TRADES, MIN_STAKE_USD } from "@/lib/trades/labels";
import { expiryOf, parseDirection, parseDuration, parseLeverage, parseTarget, validateTargets } from "@/lib/trades/math";
import { requireKey } from "@/lib/transfers/request";
import { newCode } from "@/lib/transfers/rules";

export type OpenTradeInput = {
  userId: string;
  mode: AccountMode;
  symbol: string;
  direction: string;
  stake: string;
  leverage: string;
  durationSeconds: string;
  takeProfit?: string;
  stopLoss?: string;
  idempotencyKey: string;
  /** Tests only: the moment of the fill. */
  now?: Date;
};

const TX = { maxWait: 10_000, timeout: 20_000 };
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** A key replays only its own user's trade. */
async function findReplay(db: Db, userId: string, key: string): Promise<Trade | null> {
  const existing = await db.trade.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId) throw new ValidationError("This request key was already used for a different request");
  return existing;
}

/**
 * Opens a timed leveraged trade at the server's fresh price. In one transaction it creates the trade and moves the stake from
 * AVAILABLE to LOCKED (TRADE_OPEN); the ledger's no-overdraft rule refuses a stake above the available balance. The user comes
 * from the session and the mode from the active account, never from the form. Checks run in the order the spec gives.
 */
export async function openTrade(db: PrismaClient, feed: PriceFeed, input: OpenTradeInput): Promise<{ trade: Trade; replayed: boolean }> {
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key);
  if (replay) return { trade: replay, replayed: true };

  await assertCanTrade(db, input.userId);
  const now = input.now ?? new Date();
  const { instrument, price } = await quoteForFill(db, feed, input.symbol.trim().toUpperCase(), now);
  const direction = parseDirection(input.direction);
  const leverage = parseLeverage(input.leverage);
  const durationSeconds = parseDuration(input.durationSeconds);
  const usd = await getAsset(db, "USD");
  const stake = parseAmount(requirePositive(input.stake.trim()), usd.scale);
  if (stake.lt(MIN_STAKE_USD)) throw new ValidationError("The minimum stake is $1.00");
  const takeProfit = parseTarget(input.takeProfit, "take-profit");
  const stopLoss = parseTarget(input.stopLoss, "stop-loss");
  validateTargets({ direction, entry: price, takeProfit, stopLoss });

  const accountId = (await ensureTradingAccounts(db, input.userId))[input.mode];
  try {
    const trade = await db.$transaction(async (tx) => {
      // One user's opens run one at a time, so two simultaneous opens cannot both pass the open-trade cap.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`trades:${input.userId}`}, 0))`;
      const openCount = await tx.trade.count({ where: { userId: input.userId, status: "OPEN" } });
      if (openCount >= MAX_OPEN_TRADES) throw new ValidationError(`You can have at most ${MAX_OPEN_TRADES} open trades. Close one first`);
      const row = await tx.trade.create({
        data: {
          reference: newCode("TRD"), userId: input.userId, accountId, instrumentId: instrument.id, direction, stake, leverage,
          durationSeconds, entryPrice: price, openedAt: now, expiresAt: expiryOf(now, durationSeconds), takeProfit, stopLoss,
          idempotencyKey: key,
        },
      });
      await post(tx, {
        legs: [
          { accountId, symbol: "USD", bucket: "AVAILABLE", amount: dec(stake).neg() },
          { accountId, symbol: "USD", bucket: "LOCKED", amount: stake },
        ],
        type: "TRADE_OPEN",
        actorId: input.userId,
        reason: "Trade opened",
        reference: row.reference,
        idempotencyKey: `trade:${row.id}:open`,
      });
      return row;
    }, TX);
    return { trade, replayed: false };
  } catch (error) {
    // A simultaneous request with the same key won: hand back its trade.
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key);
      if (winner) return { trade: winner, replayed: true };
    }
    throw error;
  }
}
