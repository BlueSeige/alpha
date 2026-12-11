import { Prisma, type Asset, type Instrument } from "@/generated/prisma/client";
import { dec } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { houseBase, houseCandles, houseTicker } from "@/lib/markets/house";
import { FeedError, type Candle, type Interval, type PriceFeed, type Ticker } from "@/lib/markets/types";
import { isSimulation } from "@/lib/simulation";

/** A fill needs a price read at most this long ago. */
export const FILL_MAX_AGE_MS = 15_000;
/** How long one feed read is shared by every caller of this server instance. */
export const CACHE_MS = 3_000;

/** One feed read, and (once started) the single write of its prices that every caller of this read waits for. */
type Entry = { at: number; promise: Promise<Map<string, Ticker>>; persist: Promise<void> | null };
const cache = new WeakMap<PriceFeed, Entry>();

function cachedTickers(feed: PriceFeed, symbols: string[], nowMs: number): Entry {
  const hit = cache.get(feed);
  if (hit && nowMs - hit.at >= 0 && nowMs - hit.at < CACHE_MS) return hit;
  const entry: Entry = { at: nowMs, promise: feed.tickers(symbols), persist: null };
  cache.set(feed, entry);
  // A failed read must not be served from the cache: the next caller tries again.
  entry.promise.catch(() => {
    if (cache.get(feed) === entry) cache.delete(feed);
  });
  return entry;
}

export function isFresh(at: Date | null, now: Date, maxAgeMs: number = FILL_MAX_AGE_MS): boolean {
  if (!at) return false;
  const age = now.getTime() - at.getTime();
  return age <= maxAgeMs && age >= -5_000; // a little clock skew between server instances is tolerated
}

/**
 * Whether a stored price may be shown and used for a fill. Live: it was read at most FILL_MAX_AGE_MS ago. Simulation mode: an
 * admin price does not tick, so any stored price is usable; only a missing one is not.
 */
export function isUsable(at: Date | null, now: Date): boolean {
  return isSimulation() ? at !== null : isFresh(at, now);
}

/** The instrument's price in USD. A feed quoted as units per USD is inverted, and so is its 24-hour change. */
export function toInstrumentQuote(ticker: Ticker, invert: boolean): Ticker {
  if (!invert) return ticker;
  const price = dec(1).div(ticker.price).toDecimalPlaces(18);
  const base = ticker.change24h === null ? null : dec(100).plus(ticker.change24h);
  const change24h = base === null || base.lte(0) ? null : dec(100).div(base).minus(1).times(100).toDecimalPlaces(8);
  return { price, change24h };
}

/**
 * Prices every feedless instrument with the platform's own generator (priceSource HOUSE), then reads the feed (shared for
 * CACHE_MS) and stores every price it returned on the instrument and on the linked asset (priceSource FEED), stamped with the
 * time of the read. Returns false when the feed could not be read; the last good feed prices stay, and go stale after
 * FILL_MAX_AGE_MS. House prices never depend on the feed.
 */
export async function refreshQuotes(db: Db, feed: PriceFeed, now: Date = new Date()): Promise<boolean> {
  if (isSimulation()) return true; // admin prices never come from the feed
  await persistHouseQuotes(db, now);
  const instruments = await db.instrument.findMany({ where: { feedSymbol: { not: null } }, select: { id: true, feedSymbol: true, invert: true } });
  if (instruments.length === 0) return true;
  const entry = cachedTickers(feed, instruments.map((instrument) => instrument.feedSymbol as string), now.getTime());
  let tickers: Map<string, Ticker>;
  try {
    tickers = await entry.promise;
  } catch (error) {
    console.warn("[prices] feed read failed:", error instanceof Error ? error.message : error);
    return false;
  }
  // The first caller writes; everyone sharing this read waits for that write, so nobody reads the old price meanwhile.
  if (!entry.persist) {
    const write = persistQuotes(db, instruments, tickers, new Date(entry.at));
    entry.persist = write;
    write.catch(() => {
      if (entry.persist === write) entry.persist = null;
    });
  }
  await entry.persist;
  return true;
}

async function persistQuotes(
  db: Db,
  instruments: { id: string; feedSymbol: string | null; invert: boolean }[],
  tickers: Map<string, Ticker>,
  readAt: Date,
): Promise<void> {
  const rows = instruments.flatMap((instrument) => {
    const ticker = tickers.get(instrument.feedSymbol as string);
    if (!ticker || !ticker.price.gt(0)) return []; // a symbol the feed did not return, or a non-price, is never stored
    const quote = toInstrumentQuote(ticker, instrument.invert);
    return [{ id: instrument.id, price: quote.price.toFixed(), change: quote.change24h?.toFixed() ?? null }];
  });
  if (rows.length === 0) return;
  const values = Prisma.join(rows.map((row) => Prisma.sql`(${row.id}, ${row.price}::numeric, ${row.change}::numeric)`));
  await db.$executeRaw`
    UPDATE "Instrument" AS i
    SET "price" = v.price, "change24h" = v.change, "priceUpdatedAt" = ${readAt}
    FROM (VALUES ${values}) AS v(id, price, change)
    WHERE i."id" = v.id AND (i."priceUpdatedAt" IS NULL OR i."priceUpdatedAt" < ${readAt})`;
  await db.$executeRaw`
    UPDATE "Asset" AS a
    SET "priceUsd" = i."price", "priceSource" = 'FEED', "priceUpdatedAt" = i."priceUpdatedAt"
    FROM "Instrument" AS i
    WHERE i."assetId" = a."id" AND i."feedSymbol" IS NOT NULL AND i."price" IS NOT NULL AND i."priceUpdatedAt" = ${readAt}`;
}

/** Stores the platform's own price of every feedless instrument on the instrument and on the linked asset (priceSource HOUSE). */
async function persistHouseQuotes(db: Db, now: Date): Promise<void> {
  const instruments = await db.instrument.findMany({ where: { feedSymbol: null }, select: { id: true, symbol: true } });
  const rows = instruments.flatMap((instrument) => {
    const base = houseBase(instrument.symbol);
    if (!base) return [];
    const ticker = houseTicker(base, now.getTime());
    return [{ id: instrument.id, price: ticker.price.toFixed(), change: ticker.change24h?.toFixed() ?? null }];
  });
  if (rows.length === 0) return;
  const values = Prisma.join(rows.map((row) => Prisma.sql`(${row.id}, ${row.price}::numeric, ${row.change}::numeric)`));
  await db.$executeRaw`
    UPDATE "Instrument" AS i
    SET "price" = v.price, "change24h" = v.change, "priceUpdatedAt" = ${now}
    FROM (VALUES ${values}) AS v(id, price, change)
    WHERE i."id" = v.id`;
  await db.$executeRaw`
    UPDATE "Asset" AS a
    SET "priceUsd" = i."price", "priceSource" = 'HOUSE', "priceUpdatedAt" = ${now}
    FROM "Instrument" AS i
    WHERE i."assetId" = a."id" AND i."feedSymbol" IS NULL AND i."price" IS NOT NULL`;
}

/** The stored price, if it was read at most FILL_MAX_AGE_MS before `now` (any age in Simulation mode). Otherwise "Price unavailable". */
export async function freshInstrumentPrice(db: Db, instrumentId: string, now: Date): Promise<Prisma.Decimal> {
  const instrument = await db.instrument.findUnique({ where: { id: instrumentId } });
  if (!instrument || !instrument.price || !isUsable(instrument.priceUpdatedAt, now)) throw new PriceUnavailableError();
  return dec(instrument.price);
}

/** The server's own fresh price for opening a trade. Never a price from the browser. */
export async function quoteForFill(
  db: Db,
  feed: PriceFeed,
  symbol: string,
  now: Date = new Date(),
): Promise<{ instrument: Instrument; price: Prisma.Decimal }> {
  await refreshQuotes(db, feed, now);
  const instrument = await db.instrument.findUnique({ where: { symbol } });
  if (!instrument) throw new NotFoundError(`Unknown instrument ${symbol}`);
  if (!instrument.enabled || !instrument.tradable) throw new ValidationError(`${instrument.symbol} cannot be traded`);
  return { instrument, price: await freshInstrumentPrice(db, instrument.id, now) };
}

/** An asset's fresh USD price for Convert. USD and USDT (treated as USD) are exactly 1. Call refreshQuotes first. */
export async function assetUsdPrice(db: Db, asset: Asset, now: Date): Promise<Prisma.Decimal> {
  if (asset.symbol === "USD" || asset.symbol === "USDT") return dec(1);
  const instrument = await db.instrument.findFirst({ where: { assetId: asset.id, enabled: true }, orderBy: { sortOrder: "asc" } });
  if (!instrument) throw new ValidationError(`${asset.symbol} has no live price and cannot be converted`);
  return freshInstrumentPrice(db, instrument.id, now);
}

/** Candles in the instrument's own terms: for an inverted instrument every price is inverted and the high and low swap. */
export async function instrumentCandles(
  feed: PriceFeed,
  instrument: { symbol: string; feedSymbol: string | null; invert: boolean },
  interval: Interval,
  startMs: number,
  endMs: number,
): Promise<Candle[]> {
  const base = instrument.feedSymbol ? null : houseBase(instrument.symbol);
  if (!instrument.feedSymbol && !base) throw new FeedError(`The instrument ${instrument.symbol} has no price generator`);
  const candles = instrument.feedSymbol
    ? await feed.candles(instrument.feedSymbol, interval, startMs, endMs)
    : houseCandles(base as Prisma.Decimal, interval, startMs, endMs);
  if (!instrument.invert) return candles;
  const inv = (value: Prisma.Decimal) => dec(1).div(value).toDecimalPlaces(18);
  return candles.map((candle) => ({ openTime: candle.openTime, open: inv(candle.open), high: inv(candle.low), low: inv(candle.high), close: inv(candle.close) }));
}
