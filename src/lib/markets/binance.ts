import type { Prisma } from "@/generated/prisma/client";
import { dec } from "@/lib/ledger/decimal";
import { FeedError, INTERVAL_MS, type Candle, type Interval, type PriceFeed, type Ticker } from "@/lib/markets/types";

/** The market-data host first: api.binance.com answers 451 to US-hosted serverless functions. */
export const BINANCE_HOSTS = ["https://data-api.binance.vision", "https://api.binance.com"] as const;

const TIMEOUT_MS = 4_000;
const PAGE_SIZE = 1000;
/** Pages per candles() call, so at most 5000 candles: about 83 minutes of 1s candles or about 3.4 days of 1m candles. Callers choose windows to fit. */
const MAX_PAGES = 5;
/** Binance accepts many symbols in one ticker request; stay well inside its URL and weight limits. */
const TICKER_BATCH = 100;
const SINGLE_CONCURRENCY = 5;
const SYMBOL = /^[A-Z0-9]{2,20}$/;
const PRICE = /^\d+(\.\d+)?$/;
const PERCENT = /^-?\d+(\.\d+)?$/;
const MAX_PRICE = dec("1000000000000");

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

/** `status` is 400 (Binance's own "bad request", a definitive answer) or 2xx with a JSON body. Everything else tries the next host. */
type Answer = { status: number; body: unknown };

async function getJson(fetchImpl: typeof fetch, path: string, timeoutMs: number): Promise<Answer> {
  let lastProblem = "no host tried";
  for (const host of BINANCE_HOSTS) {
    try {
      const response = await fetchImpl(`${host}${path}`, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
      if (response.status === 400) return { status: 400, body: await response.json().catch(() => null) };
      if (!response.ok) {
        lastProblem = `${host} answered ${response.status}`;
        continue;
      }
      // A 200 that is not JSON is a CDN or maintenance page: the other host may still answer properly.
      const body: unknown = await response.json().catch(() => undefined);
      if (body === undefined) {
        lastProblem = `${host} answered something that is not JSON`;
        continue;
      }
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

/** Runs `task` over `items` with at most `limit` in flight and collects every outcome, so one failure cannot discard the others. */
async function settleLimited<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = (await Promise.allSettled([task(items[index])]))[0];
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export function createBinanceFeed(fetchImpl: typeof fetch = fetch, timeoutMs: number = TIMEOUT_MS): PriceFeed {
  return {
    name: "binance",

    async tickers(symbols) {
      const wanted = [...new Set(symbols)].filter((symbol) => SYMBOL.test(symbol));
      if (wanted.length === 0) return new Map();
      const chunks: string[][] = [];
      for (let i = 0; i < wanted.length; i += TICKER_BATCH) chunks.push(wanted.slice(i, i + TICKER_BATCH));

      const found = new Map<string, Ticker>();
      let failures = 0;
      const retry: string[] = [];
      const batches = await settleLimited(chunks, SINGLE_CONCURRENCY, async (chunk) => {
        const answer = await getJson(fetchImpl, `/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(chunk))}`, timeoutMs);
        return answer.status === 400 ? null : parseTickers(answer.body);
      });
      batches.forEach((outcome, index) => {
        if (outcome.status === "rejected") failures++;
        else if (outcome.value === null) retry.push(...chunks[index]);
        else for (const [symbol, ticker] of outcome.value) found.set(symbol, ticker);
      });

      // One unknown symbol fails its whole batch: ask one by one so the others still get a price.
      const singles = await settleLimited(retry, SINGLE_CONCURRENCY, async (symbol) => {
        const answer = await getJson(fetchImpl, `/api/v3/ticker/24hr?symbol=${symbol}`, timeoutMs);
        return answer.status === 400 ? new Map<string, Ticker>() : parseTickers([answer.body]);
      });
      for (const outcome of singles) {
        if (outcome.status === "rejected") failures++;
        else for (const [symbol, ticker] of outcome.value) found.set(symbol, ticker);
      }

      // Partial answers are fine (a missing symbol is "unknown"); an answer that could be nothing but failures is not.
      if (failures > 0 && found.size === 0) throw new FeedError("Binance tickers could not be read");
      return found;
    },

    async candles(symbol, interval: Interval, startMs, endMs) {
      if (!SYMBOL.test(symbol)) throw new FeedError("Invalid symbol");
      // An empty list would read as "the price never moved": a bad window is an error, not "no candles".
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs >= endMs) throw new FeedError("invalid candle window");
      const step = INTERVAL_MS[interval];
      const out: Candle[] = [];
      let from = startMs;
      for (let page = 0; page < MAX_PAGES && from < endMs; page++) {
        const answer = await getJson(
          fetchImpl,
          `/api/v3/klines?symbol=${symbol}&interval=${interval}&startTime=${from}&endTime=${endMs - 1}&limit=${PAGE_SIZE}`,
          timeoutMs,
        );
        if (answer.status === 400) throw new FeedError("Candle request refused (400)");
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
