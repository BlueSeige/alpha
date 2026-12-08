import { Prisma, type Asset, type PrismaClient, type Swap } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { assertCanTrade } from "@/lib/admin/restrictions";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { dec, parseAmount, requirePositive, ZERO } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import type { AccountMode } from "@/lib/mode";
import { MIN_SWAP_USD } from "@/lib/trades/labels";
import { requireKey } from "@/lib/transfers/request";

const TX = { maxWait: 10_000, timeout: 20_000 };
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
const REUSED_KEY = "This request key was already used for a different request";
const PRICE_MOVED = "The price changed. Try again";

export type StockRow = {
  symbol: string;
  name: string;
  priceUsd: string;
  /** Percent, from the linked STOCK instrument, or null. */
  change24h: string | null;
  /** The sellable (AVAILABLE) quantity; locked or vaulted amounts are not included. */
  quantity: string;
  valueUsd: string;
};

/** Every enabled STOCK asset with its indicative price, the linked instrument's 24h change and the account's holding. Held stocks first. */
export async function listStocks(db: Db, userId: string, mode: AccountMode): Promise<StockRow[]> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const [assets, balances, instruments] = await Promise.all([
    db.asset.findMany({ where: { kind: "STOCK", enabled: true }, orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }] }),
    db.balance.findMany({ where: { accountId, asset: { kind: "STOCK" } } }),
    db.instrument.findMany({ where: { category: "STOCK", assetId: { not: null } }, select: { assetId: true, change24h: true } }),
  ]);
  const held = new Map<string, Prisma.Decimal>();
  // Sellable quantity only: LOCKED (cold storage, holds) cannot be sold, so it must not pre-fill the Sell field.
  for (const row of balances) if (row.bucket === "AVAILABLE") held.set(row.assetId, (held.get(row.assetId) ?? ZERO).plus(row.amount));
  const change = new Map(instruments.map((row) => [row.assetId as string, row.change24h]));
  const rows = assets.map((asset) => {
    const quantity = held.get(asset.id) ?? ZERO;
    const pct = change.get(asset.id) ?? null;
    return {
      quantity,
      row: {
        symbol: asset.symbol, name: asset.name, priceUsd: asset.priceUsd.toFixed(), change24h: pct ? pct.toDecimalPlaces(2).toFixed() : null,
        quantity: quantity.toFixed(), valueUsd: quantity.times(asset.priceUsd).toFixed(),
      },
    };
  });
  return [...rows.filter((entry) => entry.quantity.gt(0)), ...rows.filter((entry) => !entry.quantity.gt(0))].map((entry) => entry.row);
}

async function stockAsset(db: Db, rawSymbol: string): Promise<Asset> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!symbol) throw new ValidationError("Choose a stock");
  const asset = await getAsset(db, symbol);
  if (asset.kind !== "STOCK") throw new ValidationError("Only stocks can be bought or sold here");
  if (!asset.enabled) throw new ValidationError(`${asset.symbol} is not available`);
  return asset;
}

/** A key replays only its own user's swap, and only a swap of this stock. */
async function findReplay(db: Db, userId: string, key: string, stockId: string): Promise<Swap | null> {
  const existing = await db.swap.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId || (existing.fromAssetId !== stockId && existing.toAssetId !== stockId)) throw new ValidationError(REUSED_KEY);
  return existing;
}

type Side = { stock: Asset; usd: Asset; fromAsset: Asset; toAsset: Asset; fromAmount: Prisma.Decimal; toAmount: Prisma.Decimal; reason: string };

/** One SWAP between USD and a stock at the stock's indicative price. The price is re-read inside the transaction. */
async function swapAtIndicative(db: PrismaClient, input: { userId: string; mode: AccountMode; key: string; side: Side; auditAction: string }): Promise<{ swap: Swap; replayed: boolean }> {
  const { userId, mode, key, side } = input;
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  try {
    const swap = await db.$transaction(async (tx) => {
      const fresh = await tx.asset.findUniqueOrThrow({ where: { id: side.stock.id } });
      if (!fresh.priceUsd.eq(side.stock.priceUsd) || !fresh.enabled) throw new ValidationError(PRICE_MOVED);
      const row = await tx.swap.create({
        data: {
          userId, accountId, fromAssetId: side.fromAsset.id, toAssetId: side.toAsset.id, fromAmount: side.fromAmount, toAmount: side.toAmount,
          fromPriceUsd: side.fromAsset.id === side.stock.id ? side.stock.priceUsd : side.usd.priceUsd,
          toPriceUsd: side.toAsset.id === side.stock.id ? side.stock.priceUsd : side.usd.priceUsd,
          idempotencyKey: key,
        },
      });
      await post(tx, {
        legs: [
          { accountId, symbol: side.fromAsset.symbol, bucket: "AVAILABLE", amount: side.fromAmount.neg() },
          { accountId, symbol: side.toAsset.symbol, bucket: "AVAILABLE", amount: side.toAmount },
        ],
        type: "SWAP",
        actorId: userId,
        reason: side.reason,
        idempotencyKey: `swap:${key}`,
      });
      await writeAudit(tx, {
        actorId: userId, action: input.auditAction, targetType: "Swap", targetId: row.id, userId,
        meta: { symbol: side.stock.symbol, mode, from: side.fromAsset.symbol, to: side.toAsset.symbol, fromAmount: side.fromAmount.toFixed(), toAmount: side.toAmount.toFixed(), priceUsd: side.stock.priceUsd.toFixed() },
      });
      return row;
    }, TX);
    return { swap, replayed: false };
  } catch (error) {
    // A simultaneous request with the same key won: hand back its swap.
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, userId, key, side.stock.id);
      if (winner) return { swap: winner, replayed: true };
    }
    throw error;
  }
}

export type BuyStockInput = { userId: string; mode: AccountMode; symbol: string; usdAmount: string; idempotencyKey: string };

/**
 * Buys a stock with USD from the available balance at the stock's indicative catalog price (Asset.priceUsd). The USD amount is spent
 * in full; the quantity is rounded down to the stock's scale. Minimum $1. No real shares exist. Works on both accounts.
 */
export async function buyStock(db: PrismaClient, input: BuyStockInput): Promise<{ swap: Swap; replayed: boolean }> {
  const key = requireKey(input.idempotencyKey);
  const stock = await stockAsset(db, input.symbol);
  const replay = await findReplay(db, input.userId, key, stock.id);
  if (replay) return { swap: replay, replayed: true };
  await assertCanTrade(db, input.userId);
  const usd = await getAsset(db, "USD");
  const fromAmount = parseAmount(requirePositive(input.usdAmount.trim()), usd.scale);
  if (fromAmount.lt(MIN_SWAP_USD)) throw new ValidationError("The minimum purchase is $1.00");
  const toAmount = dec(fromAmount).div(stock.priceUsd).toDecimalPlaces(stock.scale, Prisma.Decimal.ROUND_DOWN);
  if (!toAmount.gt(0)) throw new ValidationError("That amount is too small to buy any of this stock");
  return swapAtIndicative(db, {
    userId: input.userId, mode: input.mode, key, auditAction: "stock.buy",
    side: { stock, usd, fromAsset: usd, toAsset: stock, fromAmount, toAmount, reason: `Buy ${stock.symbol}` },
  });
}

export type SellStockInput = { userId: string; mode: AccountMode; symbol: string; quantity: string; idempotencyKey: string };

/** Sells a held stock for USD at its indicative catalog price, rounded down to the cent scale. Any quantity up to the holding; trading restrictions apply. */
export async function sellStock(db: PrismaClient, input: SellStockInput): Promise<{ swap: Swap; replayed: boolean }> {
  const key = requireKey(input.idempotencyKey);
  const stock = await stockAsset(db, input.symbol);
  const replay = await findReplay(db, input.userId, key, stock.id);
  if (replay) return { swap: replay, replayed: true };
  await assertCanTrade(db, input.userId);
  const usd = await getAsset(db, "USD");
  const fromAmount = parseAmount(requirePositive(input.quantity.trim()), stock.scale);
  if (!fromAmount.gt(0)) throw new ValidationError("That quantity is too small");
  const toAmount = dec(fromAmount).times(stock.priceUsd).toDecimalPlaces(usd.scale, Prisma.Decimal.ROUND_DOWN);
  if (!toAmount.gt(0)) throw new ValidationError("That quantity is too small to sell");
  return swapAtIndicative(db, {
    userId: input.userId, mode: input.mode, key, auditAction: "stock.sell",
    side: { stock, usd, fromAsset: stock, toAsset: usd, fromAmount, toAmount, reason: `Sell ${stock.symbol}` },
  });
}
