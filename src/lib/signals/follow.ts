import type { PrismaClient, Trade } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { assertPlatformProductAllowed } from "@/lib/earn/rules";
import { ValidationError } from "@/lib/ledger/errors";
import type { PriceFeed } from "@/lib/markets/types";
import type { AccountMode } from "@/lib/mode";
import { openTrade } from "@/lib/trades/open";

export type FollowIdeaInput = { userId: string; mode: AccountMode; ideaId: string; stake: string; idempotencyKey: string; /** Tests only. */ now?: Date };

/**
 * Trades a published idea in one click. The buyer needs a running purchase of the idea's plan on this account; the trade is then
 * opened by the existing openTrade with the idea's own parameters (price, limits, targets and the trade cap are all its checks).
 */
export async function followIdea(db: PrismaClient, feed: PriceFeed, input: FollowIdeaInput): Promise<{ trade: Trade; replayed: boolean }> {
  assertPlatformProductAllowed(input.mode);
  const now = input.now ?? new Date();
  const idea = await db.tradeIdea.findUnique({ where: { id: input.ideaId }, include: { instrument: { select: { symbol: true } } } });
  if (!idea || idea.status !== "ACTIVE" || idea.expiresAt <= now) throw new ValidationError("This trade idea is no longer active");
  const accountId = (await ensureTradingAccounts(db, input.userId))[input.mode];
  const owned = await db.signalPurchase.count({ where: { accountId, planId: idea.planId, startsAt: { lte: now }, endsAt: { gt: now } } });
  if (owned === 0) throw new ValidationError("Buy this signal to trade its ideas");
  return openTrade(db, feed, {
    userId: input.userId,
    mode: input.mode,
    symbol: idea.instrument.symbol,
    direction: idea.direction,
    stake: input.stake,
    leverage: String(idea.leverage),
    durationSeconds: String(idea.durationSeconds),
    takeProfit: idea.takeProfit?.toFixed(),
    stopLoss: idea.stopLoss?.toFixed(),
    idempotencyKey: input.idempotencyKey,
    now: input.now,
  });
}
