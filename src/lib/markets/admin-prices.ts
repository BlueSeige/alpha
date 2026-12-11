import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { InstrumentCategory, PriceChangeSource, TradeCloseReason } from "@/generated/prisma/enums";
import { writeAudit } from "@/lib/audit";
import { requireReason } from "@/lib/ledger/admin";
import { dec } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { houseBase, housePrice } from "@/lib/markets/house";
import { toInstrumentQuote } from "@/lib/markets/prices";
import type { PriceFeed } from "@/lib/markets/types";
import { assertSimulation } from "@/lib/simulation";
import { computePnl, parsePrice } from "@/lib/trades/math";
import { simulatedTouch } from "@/lib/trades/simulation";
import { closeInTx } from "@/lib/trades/settle";

type Tx = Prisma.TransactionClient;

const TX = { maxWait: 10_000, timeout: 20_000 };
const LOAD_TX = { maxWait: 10_000, timeout: 120_000 };
const DAY_MS = 24 * 60 * 60 * 1000;
export const LOAD_FAILED = "Could not load market prices. Try again, or set prices by hand";
const PRICE_LIMIT = dec("1000000000000000");

export type PriceWrite = {
  symbol: string;
  oldPrice: string | null;
  newPrice: string;
  /** Every trade this write closed: expired ones at the old price, crossed take-profit and stop-loss at their level. */
  closed: { reference: string; reason: TradeCloseReason }[];
};

type Locked = { id: string; symbol: string; assetId: string | null; feedSymbol: string | null; price: string | null };

/** The instrument row, locked until the transaction ends. Every instrument can be set, feed-linked or house-priced. */
async function lockInstrument(tx: Tx, rawSymbol: string): Promise<Locked> {
  const symbol = rawSymbol.trim().toUpperCase();
  const rows = await tx.$queryRaw<Locked[]>`
    SELECT "id", "symbol", "assetId", "feedSymbol", "price"::text AS "price"
    FROM "Instrument" WHERE "symbol" = ${symbol} FOR UPDATE`;
  const instrument = rows[0];
  if (!instrument) throw new NotFoundError("Unknown instrument");
  return instrument;
}

/**
 * One price change, inside the caller's transaction (the instrument row is already locked): settles the instrument's expired
 * trades at the OLD price, writes the new price (instrument and linked asset), appends the history row, then closes every
 * not-yet-expired trade the new price crosses at its take-profit or stop-loss level, and audits. All of these are system
 * closes: nobody is notified. The OPEN trades are locked (ordered by account, then id) before any decision is made, so a
 * simultaneous cron or user close either finishes first or finds the trade closed.
 */
async function applyPrice(
  tx: Tx,
  instrument: Locked,
  newPrice: Prisma.Decimal,
  context: { actorId: string; reason: string; source: PriceChangeSource; now: Date },
): Promise<PriceWrite> {
  const { actorId, reason, source, now } = context;
  const oldPrice = instrument.price === null ? null : dec(instrument.price);
  if (oldPrice && oldPrice.eq(newPrice)) throw new ValidationError("The price is unchanged");
  if (newPrice.gte(PRICE_LIMIT)) throw new ValidationError("The price is too large");

  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Trade" WHERE "instrumentId" = ${instrument.id} AND "status" = 'OPEN'
    ORDER BY "accountId", "id" FOR UPDATE`;
  const trades = locked.length === 0 ? [] : await tx.trade.findMany({ where: { id: { in: locked.map((row) => row.id) } }, orderBy: [{ accountId: "asc" }, { id: "asc" }] });
  const closed: PriceWrite["closed"] = [];
  const system = { closedBy: null, actorId: null } as const;

  // Expired trades are settled at the price that was in effect when they expired. With no price in effect they stay open.
  const live = [];
  for (const trade of trades) {
    if (trade.expiresAt.getTime() <= now.getTime() && oldPrice) {
      const pnl = computePnl({ stake: trade.stake, leverage: trade.leverage, direction: trade.direction, entry: trade.entryPrice, exit: oldPrice });
      await closeInTx(tx, trade, { reason: "EXPIRY", exitPrice: oldPrice, pnl, at: trade.expiresAt, ...system });
      closed.push({ reference: trade.reference, reason: "EXPIRY" });
    } else if (trade.expiresAt.getTime() > now.getTime()) {
      live.push(trade);
    }
  }

  // The 24-hour change is derived from the admin's own history, and refreshed whenever the price changes.
  const earliest = await tx.instrumentPriceChange.findFirst({
    where: { instrumentId: instrument.id, createdAt: { gte: new Date(now.getTime() - DAY_MS), lte: now } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const base = earliest ? (earliest.oldPrice ?? earliest.newPrice) : oldPrice;
  const change24h = base && base.gt(0) ? dec(newPrice).div(base).minus(1).times(100).toDecimalPlaces(8) : dec(0);

  await tx.instrument.update({ where: { id: instrument.id }, data: { price: newPrice, priceUpdatedAt: now, change24h } });
  if (instrument.assetId) {
    const asset = await tx.asset.findUniqueOrThrow({ where: { id: instrument.assetId } });
    if (asset.symbol !== "USD" && asset.symbol !== "USDT") {
      await tx.asset.update({ where: { id: asset.id }, data: { priceUsd: newPrice, priceSource: "SIMULATION", priceUpdatedAt: now } });
    }
  }
  await tx.instrumentPriceChange.create({
    data: { instrumentId: instrument.id, oldPrice, newPrice, source, actorId, reason, createdAt: now },
  });

  for (const trade of live) {
    const touch = simulatedTouch({
      direction: trade.direction,
      takeProfit: trade.takeProfit ? dec(trade.takeProfit) : null,
      stopLoss: trade.stopLoss ? dec(trade.stopLoss) : null,
      price: newPrice,
    });
    if (!touch) continue;
    const pnl = computePnl({ stake: trade.stake, leverage: trade.leverage, direction: trade.direction, entry: trade.entryPrice, exit: touch.level });
    await closeInTx(tx, trade, { reason: touch.reason, exitPrice: touch.level, pnl, at: now, ...system });
    closed.push({ reference: trade.reference, reason: touch.reason });
  }

  await writeAudit(tx, {
    actorId, action: "instrument.price_set", targetType: "Instrument", targetId: instrument.id,
    meta: { symbol: instrument.symbol, oldPrice: oldPrice?.toFixed() ?? null, newPrice: newPrice.toFixed(), reason, source, closedTrades: closed.length },
  });
  return { symbol: instrument.symbol, oldPrice: oldPrice?.toFixed() ?? null, newPrice: newPrice.toFixed(), closed };
}

/** Simulation mode: the administrator sets one instrument's price. Admin first, then the mode, then the reason, then the price. */
export async function setInstrumentPrice(
  db: PrismaClient,
  input: { actorId: string; symbol: string; price: string; reason: string; now?: Date },
): Promise<PriceWrite> {
  await assertAdmin(db, input.actorId);
  assertSimulation();
  const reason = requireReason(input.reason);
  const price = parsePrice(input.price);
  const now = input.now ?? new Date();
  return db.$transaction(async (tx) => {
    const instrument = await lockInstrument(tx, input.symbol);
    return applyPrice(tx, instrument, price, { actorId: input.actorId, reason, source: "ADMIN", now });
  }, TX);
}

/**
 * Simulation mode: reads the market feed ONCE, before the transaction, and writes every returned, positive, changed price as an
 * admin price change (source LOAD). The only network call Simulation mode makes, and only when an admin asks for it. A failed
 * read changes nothing. Instruments the feed did not return, or whose price is unchanged, are skipped. House-priced instruments
 * (no feed symbol) are priced by the platform's own generator at the same moment.
 */
export async function loadMarketPrices(
  db: PrismaClient,
  feed: PriceFeed,
  input: { actorId: string; reason: string; now?: Date },
): Promise<{ updated: number; unchanged: number; missing: string[]; closedTrades: number }> {
  await assertAdmin(db, input.actorId);
  assertSimulation();
  const reason = requireReason(input.reason);
  const now = input.now ?? new Date();
  const instruments = await db.instrument.findMany({
    select: { symbol: true, feedSymbol: true, invert: true },
    orderBy: [{ category: "asc" }, { sortOrder: "asc" }, { symbol: "asc" }],
  });
  const feedSymbols = instruments.filter((instrument) => instrument.feedSymbol !== null).map((instrument) => instrument.feedSymbol as string);
  let tickers;
  try {
    tickers = await feed.tickers(feedSymbols);
  } catch (error) {
    console.warn("[prices] loading market prices failed:", error instanceof Error ? error.message : error);
    throw new ValidationError(LOAD_FAILED);
  }

  return db.$transaction(async (tx) => {
    let updated = 0;
    let unchanged = 0;
    let closedTrades = 0;
    const missing: string[] = [];
    for (const { symbol, feedSymbol, invert } of instruments) {
      const base = feedSymbol === null ? houseBase(symbol) : null;
      const ticker = feedSymbol === null ? null : tickers.get(feedSymbol);
      const price = ticker && ticker.price.gt(0)
        ? toInstrumentQuote(ticker, invert).price
        : base && !ticker ? housePrice(base, now.getTime()) : null;
      if (!price || !price.gt(0) || price.gte(PRICE_LIMIT)) {
        missing.push(symbol);
        continue;
      }
      const instrument = await lockInstrument(tx, symbol);
      if (instrument.price !== null && dec(instrument.price).eq(price)) {
        unchanged += 1;
        continue;
      }
      const write = await applyPrice(tx, instrument, price, { actorId: input.actorId, reason, source: "LOAD", now });
      updated += 1;
      closedTrades += write.closed.length;
    }
    return { updated, unchanged, missing, closedTrades };
  }, LOAD_TX);
}

export type StockPriceWrite = { symbol: string; oldPrice: string; newPrice: string };

/**
 * Simulation mode: the administrator sets a STOCK asset's USD price (what the stock trades at). Admin first, then the mode, then
 * the reason, then the price. Updates the asset and the linked stock instrument's price and change figure (the percentage from the
 * previous price), and audits `asset.price_set`. Existing holdings are revalued; no trade is opened or closed by this.
 */
export async function setStockPrice(
  db: PrismaClient,
  input: { actorId: string; symbol: string; price: string; reason: string; now?: Date },
): Promise<StockPriceWrite> {
  await assertAdmin(db, input.actorId);
  assertSimulation();
  const reason = requireReason(input.reason);
  const price = parsePrice(input.price);
  if (price.gte(PRICE_LIMIT)) throw new ValidationError("The price is too large");
  const now = input.now ?? new Date();
  const symbol = input.symbol.trim().toUpperCase();
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; kind: string; price: string }[]>`
      SELECT "id", "kind"::text AS "kind", "priceUsd"::text AS "price" FROM "Asset" WHERE "symbol" = ${symbol} FOR UPDATE`;
    const asset = rows[0];
    if (!asset) throw new NotFoundError("Unknown stock");
    if (asset.kind !== "STOCK") throw new ValidationError(`${symbol} is not a stock`);
    const oldPrice = dec(asset.price);
    if (oldPrice.eq(price)) throw new ValidationError("The price is unchanged");
    await tx.asset.update({ where: { id: asset.id }, data: { priceUsd: price, priceSource: "SIMULATION", priceUpdatedAt: now } });
    const change24h = oldPrice.gt(0) ? dec(price).div(oldPrice).minus(1).times(100).toDecimalPlaces(8) : dec(0);
    await tx.instrument.updateMany({ where: { assetId: asset.id, category: "STOCK" }, data: { price, change24h, priceUpdatedAt: now } });
    await writeAudit(tx, {
      actorId: input.actorId, action: "asset.price_set", targetType: "Asset", targetId: asset.id,
      meta: { symbol, from: oldPrice.toFixed(), to: price.toFixed(), reason, source: "SIMULATION" },
    });
    return { symbol, oldPrice: oldPrice.toFixed(), newPrice: price.toFixed() };
  }, TX);
}

export type StockPriceRow = { symbol: string; name: string; price: string; priceSource: string; priceUpdatedAt: Date };

/** The enabled STOCK assets and their indicative prices, for the admin's Stocks section. */
export async function listStockPrices(db: PrismaClient, actorId: string): Promise<StockPriceRow[]> {
  await assertAdmin(db, actorId);
  const rows = await db.asset.findMany({ where: { kind: "STOCK", enabled: true }, orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }] });
  return rows.map((row) => ({ symbol: row.symbol, name: row.name, price: row.priceUsd.toFixed(), priceSource: row.priceSource, priceUpdatedAt: row.priceUpdatedAt }));
}

export type PriceRow = {
  symbol: string;
  name: string;
  category: InstrumentCategory;
  price: string | null;
  change24h: string | null;
  priceUpdatedAt: Date | null;
  openTrades: number;
};

/** Every instrument an administrator can set a price for, with their open-trade counts. */
export async function listInstrumentPrices(db: PrismaClient, actorId: string): Promise<PriceRow[]> {
  await assertAdmin(db, actorId);
  const rows = await db.instrument.findMany({
    orderBy: [{ category: "asc" }, { sortOrder: "asc" }, { symbol: "asc" }],
    include: { _count: { select: { trades: { where: { status: "OPEN" } } } } },
  });
  return rows.map((row) => ({
    symbol: row.symbol, name: row.name, category: row.category, price: row.price?.toFixed() ?? null,
    change24h: row.change24h?.toFixed() ?? null, priceUpdatedAt: row.priceUpdatedAt, openTrades: row._count.trades,
  }));
}

export type PriceChangeRow = {
  id: string;
  symbol: string;
  oldPrice: string | null;
  newPrice: string;
  source: PriceChangeSource;
  actorId: string;
  actorName: string;
  reason: string;
  createdAt: Date;
};

const MAX_CHANGES = 200;

/** The latest price changes, newest first, optionally for one instrument. */
export async function listPriceChanges(
  db: PrismaClient,
  actorId: string,
  options: { symbol?: string; take?: number } = {},
): Promise<PriceChangeRow[]> {
  await assertAdmin(db, actorId);
  const take = Math.min(Math.max(Math.trunc(options.take ?? 50), 1), MAX_CHANGES);
  const rows = await db.instrumentPriceChange.findMany({
    where: options.symbol ? { instrument: { symbol: options.symbol.trim().toUpperCase() } } : {},
    include: { instrument: { select: { symbol: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
  const users = await db.user.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.actorId))] } }, select: { id: true, name: true } });
  const names = new Map(users.map((user) => [user.id, user.name]));
  return rows.map((row) => ({
    id: row.id, symbol: row.instrument.symbol, oldPrice: row.oldPrice?.toFixed() ?? null, newPrice: row.newPrice.toFixed(),
    source: row.source, actorId: row.actorId, actorName: names.get(row.actorId) ?? "Unknown", reason: row.reason, createdAt: row.createdAt,
  }));
}
