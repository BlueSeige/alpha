import type { Prisma } from "@/generated/prisma/client";
import { dec } from "@/lib/ledger/decimal";
import { FeedError, INTERVAL_MS, type Candle, type Interval, type PriceFeed, type Ticker } from "@/lib/markets/types";

/** The market-data host first: api.binance.com answers 451 to US-hosted serverless functions. */
export const BINANCE_HOSTS = ["https://data-api.binance.vision", "https://api.binance.com"] as const;

const TIMEOUT_MS = 4_000;
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
const SYMBOL = /^[A-Z0-9]{2,20}$/;
const PRICE = /^\d+(\.\d+)?$/;
const PERCENT = /^-?\d+(\.\d+)?$/;
const MAX_PRICE = dec("1000000000000");
/** Statuses that say "this host, not this request": try the other host. */
const TRY_NEXT_HOST = new Set([403, 418, 429, 451]);

/** A plain positive decimal below a trillion, or null. Zero, negatives, exponents and junk are not prices. */
export function parseFeedPrice(raw: unknown): Prisma.Decimal | null {
  if (typeof raw !== "string" || !PRICE.test(raw)) return null;
  const value = dec(raw);
  return value.gt(0) && value.lt(MAX_PRICE) ? value : null;
}

export function parseFeedPercent(raw: unknown): Prisma.Decimal | null {
  if (typeof raw !== "string" || !PERCENT.test(raw)) return null;
  const value = dec(raw);
  return value.abs().lt(1_000_000) ? value : null;
}

type Answer = { status: number; body: unknown };

async function getJson(fetchImpl: typeof fetch, path: string): Promise<Answer> {
  let lastProblem = "no host tried";
  for (const host of BINANCE_HOSTS) {
    try {
      const response = await fetchImpl(`${host}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
      if (response.status >= 500 || TRY_NEXT_HOST.has(response.status)) {
        lastProblem = `${host} answered ${response.status}`;
        continue;
      }
      const body: unknown = await response.json().catch(() => null);
      return { status: response.status, body };
    } catch (error) {
      lastProblem = `${host}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  throw new FeedError(`Binance could not be reached (${lastProblem})`);
}

function parseTickers(body: unknown): Map<string, Ticker> {
  if (!Array.isArray(body)) throw new FeedError("Malformed ticker response");
  const out = new Map<string, Ticker>();
  for (const item of body) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    if (typeof row.symbol !== "string") continue;
    const price = parseFeedPrice(row.lastPrice);
    if (!price) continue;
    out.set(row.symbol, { price, change24h: parseFeedPercent(row.priceChangePercent) });
  }
  return out;
}

function parseKlines(body: unknown): Candle[] {
  if (!Array.isArray(body)) throw new FeedError("Malformed candle response");
  return body.map((row) => {
    if (!Array.isArray(row) || typeof row[0] !== "number") throw new FeedError("Malformed candle");
    const [open, high, low, close] = [row[1], row[2], row[3], row[4]].map(parseFeedPrice);
    // A missing candle would be read as "the price never went there": refuse the whole answer instead.
    if (!open || !high || !low || !close) throw new FeedError("Malformed candle");
    return { openTime: row[0], open, high, low, close };
  });
}

export function createBinanceFeed(fetchImpl: typeof fetch = fetch): PriceFeed {
  return {
    name: "binance",

    async tickers(symbols) {
      const wanted = [...new Set(symbols)].filter((symbol) => SYMBOL.test(symbol));
      if (wanted.length === 0) return new Map();
      const batch = await getJson(fetchImpl, `/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(wanted))}`);
      if (batch.status === 200) return parseTickers(batch.body);
      if (batch.status !== 400) throw new FeedError(`Ticker request failed (${batch.status})`);
      // One unknown symbol fails the whole batch: ask one by one so the others still get a price.
      const singles = await Promise.all(
        wanted.map(async (symbol) => {
          const one = await getJson(fetchImpl, `/api/v3/ticker/24hr?symbol=${symbol}`);
          return one.status === 200 ? parseTickers([one.body]) : new Map<string, Ticker>();
        }),
      );
      return new Map(singles.flatMap((map) => [...map]));
    },

    async candles(symbol, interval: Interval, startMs, endMs) {
      if (!SYMBOL.test(symbol)) throw new FeedError("Invalid symbol");
      const step = INTERVAL_MS[interval];
      const out: Candle[] = [];
      let from = startMs;
      for (let page = 0; page < MAX_PAGES && from < endMs; page++) {
        const answer = await getJson(
          fetchImpl,
          `/api/v3/klines?symbol=${symbol}&interval=${interval}&startTime=${from}&endTime=${endMs - 1}&limit=${PAGE_SIZE}`,
        );
        if (answer.status !== 200) throw new FeedError(`Candle request failed (${answer.status})`);
        const rows = parseKlines(answer.body);
        for (const candle of rows) if (candle.openTime >= startMs && candle.openTime + step <= endMs) out.push(candle);
        if (rows.length < PAGE_SIZE) return out;
        const next = rows[rows.length - 1].openTime + step;
        if (next <= from) throw new FeedError("Candle paging made no progress");
        from = next;
      }
      if (from < endMs) throw new FeedError("Too many candles requested");
      return out;
    },
  };
}
