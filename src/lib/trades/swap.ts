import { Prisma, type PrismaClient, type Swap } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { assertCanTrade } from "@/lib/admin/restrictions";
import { getAsset } from "@/lib/catalog";
import { dec, parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import { assetUsdPrice, refreshQuotes } from "@/lib/markets/prices";
import type { PriceFeed } from "@/lib/markets/types";
import type { AccountMode } from "@/lib/mode";
import { MIN_SWAP_USD } from "@/lib/trades/labels";
import { convertAmount } from "@/lib/trades/math";
import { requireKey } from "@/lib/transfers/request";

export type ConvertInput = {
  userId: string;
  mode: AccountMode;
  from: string;
  to: string;
  amount: string;
  idempotencyKey: string;
  /** Tests only. */
  now?: Date;
};

const TX = { maxWait: 10_000, timeout: 20_000 };
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** A key replays only its own user's swap. */
async function findReplay(db: Db, userId: string, key: string): Promise<Swap | null> {
  const existing = await db.swap.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId) throw new ValidationError("This request key was already used for a different request");
  return existing;
}

/**
 * Converts between two enabled fiat or crypto assets at the server's fresh USD prices, from the available balance only.
 * The received amount is rounded down to the target asset's scale. Two SWAP legs and the Swap row commit together.
 * All price reads happen on the root client before the transaction opens.
 */
export async function convert(db: PrismaClient, feed: PriceFeed, input: ConvertInput): Promise<{ swap: Swap; replayed: boolean }> {
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key);
  if (replay) return { swap: replay, replayed: true };
  await assertCanTrade(db, input.userId);

  const fromSymbol = input.from.trim().toUpperCase();
  const toSymbol = input.to.trim().toUpperCase();
  if (!fromSymbol || !toSymbol) throw new ValidationError("Choose two assets");
  if (fromSymbol === toSymbol) throw new ValidationError("Choose two different assets");
  const [fromAsset, toAsset] = await Promise.all([getAsset(db, fromSymbol), getAsset(db, toSymbol)]);
  for (const asset of [fromAsset, toAsset]) {
    if (asset.kind === "STOCK") throw new ValidationError("Stocks cannot be converted");
    if (!asset.enabled) throw new ValidationError(`${asset.symbol} is not available`);
  }
  const fromAmount = parseAmount(requirePositive(input.amount.trim()), fromAsset.scale);

  const now = input.now ?? new Date();
  await refreshQuotes(db, feed, now);
  const fromPriceUsd = await assetUsdPrice(db, fromAsset, now);
  const toPriceUsd = await assetUsdPrice(db, toAsset, now);
  if (dec(fromAmount).times(fromPriceUsd).lt(MIN_SWAP_USD)) throw new ValidationError("The minimum conversion is $1.00");
  const toAmount = convertAmount(fromAmount, fromPriceUsd, toPriceUsd, toAsset.scale);
  if (!toAmount.gt(0)) throw new ValidationError("That amount is too small to convert");

  const accountId = (await ensureTradingAccounts(db, input.userId))[input.mode];
  try {
    const swap = await db.$transaction(async (tx) => {
      const row = await tx.swap.create({
        data: {
          userId: input.userId, accountId, fromAssetId: fromAsset.id, toAssetId: toAsset.id,
          fromAmount, toAmount, fromPriceUsd, toPriceUsd, idempotencyKey: key,
        },
      });
      await post(tx, {
        legs: [
          { accountId, symbol: fromAsset.symbol, bucket: "AVAILABLE", amount: dec(fromAmount).neg() },
          { accountId, symbol: toAsset.symbol, bucket: "AVAILABLE", amount: toAmount },
        ],
        type: "SWAP",
        actorId: input.userId,
        reason: `Convert ${fromAsset.symbol} to ${toAsset.symbol}`,
        idempotencyKey: `swap:${key}`,
      });
      return row;
    }, TX);
    return { swap, replayed: false };
  } catch (error) {
    // A simultaneous request with the same key won: hand back its swap.
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key);
      if (winner) return { swap: winner, replayed: true };
    }
    throw error;
  }
}
