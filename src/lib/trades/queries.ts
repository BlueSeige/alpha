import type { InstrumentCategory, TradeCloseReason } from "@/generated/prisma/enums";
import { ensureTradingAccounts } from "@/lib/accounts";
import { NotFoundError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";
import { isUsable } from "@/lib/markets/prices";
import type { AccountMode } from "@/lib/mode";
import { computePnl } from "@/lib/trades/math";

export type MarketRow = {
  symbol: string;
  name: string;
  category: InstrumentCategory;
  feedSymbol: string | null;
  price: string | null;
  change24h: string | null;
  stale: boolean;
  tradable: boolean;
  starred: boolean;
};

/** Every enabled instrument. Stocks show their asset's indicative price and are never stale or tradable. */
export async function listMarkets(db: Db, userId: string, now: Date = new Date()): Promise<MarketRow[]> {
  const [instruments, stars] = await Promise.all([
    db.instrument.findMany({ where: { enabled: true }, include: { asset: { select: { priceUsd: true } } }, orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }] }),
    db.watchlist.findMany({ where: { userId }, select: { instrumentId: true } }),
  ]);
  const starred = new Set(stars.map((star) => star.instrumentId));
  return instruments.map((instrument) => {
    const stock = instrument.category === "STOCK";
    return {
      symbol: instrument.symbol,
      name: instrument.name,
      category: instrument.category,
      feedSymbol: instrument.feedSymbol,
      price: stock ? (instrument.asset?.priceUsd.toFixed() ?? null) : (instrument.price?.toFixed() ?? null),
      change24h: stock ? null : (instrument.change24h?.toFixed() ?? null),
      stale: !stock && !isUsable(instrument.priceUpdatedAt, now),
      tradable: !stock && instrument.tradable && instrument.feedSymbol !== null,
      starred: starred.has(instrument.id),
    };
  });
}

/** Stars or un-stars an instrument for the user. Returns true when it is starred afterwards. */
export async function toggleWatch(db: Db, input: { userId: string; symbol: string }): Promise<boolean> {
  const instrument = await db.instrument.findUnique({ where: { symbol: input.symbol } });
  if (!instrument) throw new NotFoundError("Unknown instrument");
  const removed = await db.watchlist.deleteMany({ where: { userId: input.userId, instrumentId: instrument.id } });
  if (removed.count > 0) return false;
  await db.watchlist.createMany({ data: [{ userId: input.userId, instrumentId: instrument.id }], skipDuplicates: true });
  return true;
}

export type TradeRow = {
  id: string;
  reference: string;
  symbol: string;
  direction: "BUY" | "SELL";
  stake: string;
  leverage: number;
  durationSeconds: number;
  entryPrice: string;
  exitPrice: string | null;
  takeProfit: string | null;
  stopLoss: string | null;
  openedAt: Date;
  expiresAt: Date;
  closedAt: Date | null;
  closeReason: TradeCloseReason | null;
  pnl: string | null;
  simulated: boolean;
  livePnl: string | null;
};

type WithInstrument = {
  id: string; reference: string; direction: "BUY" | "SELL"; stake: { toFixed(): string }; leverage: number; durationSeconds: number;
  entryPrice: { toFixed(): string }; exitPrice: { toFixed(): string } | null; takeProfit: { toFixed(): string } | null;
  stopLoss: { toFixed(): string } | null; openedAt: Date; expiresAt: Date; closedAt: Date | null; closeReason: TradeCloseReason | null;
  pnl: { toFixed(): string } | null; simulated: boolean; status: "OPEN" | "CLOSED";
  instrument: { symbol: string; price: { toFixed(): string } | null; priceUpdatedAt: Date | null };
};

function livePnl(trade: WithInstrument, now: Date): string | null {
  const price = trade.instrument.price;
  if (trade.status !== "OPEN" || !price || !isUsable(trade.instrument.priceUpdatedAt, now)) return null;
  return computePnl({ stake: trade.stake.toFixed(), leverage: trade.leverage, direction: trade.direction, entry: trade.entryPrice.toFixed(), exit: price.toFixed() }).toFixed();
}

function toTradeRow(trade: WithInstrument, now: Date): TradeRow {
  return {
    id: trade.id, reference: trade.reference, symbol: trade.instrument.symbol, direction: trade.direction, stake: trade.stake.toFixed(),
    leverage: trade.leverage, durationSeconds: trade.durationSeconds, entryPrice: trade.entryPrice.toFixed(),
    exitPrice: trade.exitPrice?.toFixed() ?? null, takeProfit: trade.takeProfit?.toFixed() ?? null, stopLoss: trade.stopLoss?.toFixed() ?? null,
    openedAt: trade.openedAt, expiresAt: trade.expiresAt, closedAt: trade.closedAt, closeReason: trade.closeReason,
    pnl: trade.pnl?.toFixed() ?? null, simulated: trade.simulated, livePnl: livePnl(trade, now),
  };
}

const instrumentSelect = { select: { symbol: true, price: true, priceUpdatedAt: true } } as const;

/** The active account's open trades (newest first) and its 50 most recently closed trades. */
export async function listMyTrades(db: Db, userId: string, mode: AccountMode, now: Date = new Date()): Promise<{ open: TradeRow[]; closed: TradeRow[] }> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const [open, closed] = await Promise.all([
    db.trade.findMany({ where: { accountId, status: "OPEN" }, include: { instrument: instrumentSelect }, orderBy: [{ openedAt: "desc" }, { id: "desc" }] }),
    db.trade.findMany({ where: { accountId, status: "CLOSED" }, include: { instrument: instrumentSelect }, orderBy: [{ closedAt: "desc" }, { id: "desc" }], take: 50 }),
  ]);
  return { open: open.map((t) => toTradeRow(t, now)), closed: closed.map((t) => toTradeRow(t, now)) };
}

export type SwapRow = { id: string; createdAt: Date; from: string; to: string; fromAmount: string; toAmount: string; fromPriceUsd: string; toPriceUsd: string };

export async function listSwaps(db: Db, userId: string, mode: AccountMode): Promise<SwapRow[]> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const rows = await db.swap.findMany({
    where: { accountId },
    include: { fromAsset: { select: { symbol: true } }, toAsset: { select: { symbol: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
  });
  return rows.map((row) => ({
    id: row.id, createdAt: row.createdAt, from: row.fromAsset.symbol, to: row.toAsset.symbol, fromAmount: row.fromAmount.toFixed(),
    toAmount: row.toAmount.toFixed(), fromPriceUsd: row.fromPriceUsd.toFixed(), toPriceUsd: row.toPriceUsd.toFixed(),
  }));
}

export type TicketInstrument = { symbol: string; name: string; category: InstrumentCategory; feedSymbol: string; price: string | null; stale: boolean };
export type ConvertAsset = { symbol: string; name: string; scale: number; available: string; priceUsd: string | null; quoteSymbol: string | null };
export type TicketData = { usdAvailable: string; instruments: TicketInstrument[]; convertAssets: ConvertAsset[] };

/** Everything the Buy, Sell and Convert ticket needs, for the active account. Prices here are display hints only. */
export async function getTicketData(db: Db, userId: string, mode: AccountMode, now: Date = new Date()): Promise<TicketData> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const [instruments, balances, assets] = await Promise.all([
    db.instrument.findMany({ where: { enabled: true, tradable: true, feedSymbol: { not: null }, category: { not: "STOCK" } }, orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }] }),
    db.balance.findMany({ where: { accountId, bucket: "AVAILABLE" }, include: { asset: { select: { symbol: true } } } }),
    db.asset.findMany({
      where: { enabled: true, kind: { in: ["FIAT", "CRYPTO"] } },
      include: { instruments: { where: { enabled: true, feedSymbol: { not: null } }, take: 1 } },
      orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }],
    }),
  ]);
  const available = new Map(balances.map((row) => [row.asset.symbol, row.amount.toFixed()]));
  const convertAssets: ConvertAsset[] = assets.flatMap((asset) => {
    const pinned = asset.symbol === "USD" || asset.symbol === "USDT";
    const instrument = asset.instruments[0];
    if (!pinned && !instrument) return [];
    const price = pinned ? "1" : instrument.price && isUsable(instrument.priceUpdatedAt, now) ? instrument.price.toFixed() : null;
    return [{ symbol: asset.symbol, name: asset.name, scale: asset.scale, available: available.get(asset.symbol) ?? "0", priceUsd: price, quoteSymbol: pinned ? null : instrument.symbol }];
  });
  return {
    usdAvailable: available.get("USD") ?? "0",
    instruments: instruments.map((i) => ({
      symbol: i.symbol, name: i.name, category: i.category, feedSymbol: i.feedSymbol as string,
      price: i.price?.toFixed() ?? null, stale: !isUsable(i.priceUpdatedAt, now),
    })),
    convertAssets,
  };
}

export type LiveQuote = { price: string | null; change24h: string | null; stale: boolean };
export type PricePayload = { at: string; instruments: Record<string, LiveQuote>; trades: Record<string, { pnl: string | null }>; openIds: string[] };

/** What GET /api/prices returns: quotes for every fed instrument, and live P&L for the caller's open trades in the active mode. */
export async function pricePayload(db: Db, userId: string, mode: AccountMode, now: Date = new Date()): Promise<PricePayload> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const [instruments, open] = await Promise.all([
    db.instrument.findMany({ where: { enabled: true, feedSymbol: { not: null } } }),
    db.trade.findMany({ where: { accountId, status: "OPEN" }, include: { instrument: instrumentSelect }, orderBy: [{ openedAt: "desc" }, { id: "desc" }] }),
  ]);
  return {
    at: now.toISOString(),
    instruments: Object.fromEntries(
      instruments.map((i) => [i.symbol, { price: i.price?.toFixed() ?? null, change24h: i.change24h?.toFixed() ?? null, stale: !isUsable(i.priceUpdatedAt, now) }]),
    ),
    trades: Object.fromEntries(open.map((trade) => [trade.id, { pnl: livePnl(trade, now) }])),
    openIds: open.map((trade) => trade.id),
  };
}
