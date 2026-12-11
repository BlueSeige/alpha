import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { quoteForFill, refreshQuotes } from "@/lib/markets/prices";
import { openTrade, type OpenTradeInput } from "@/lib/trades/open";
import { convert } from "@/lib/trades/swap";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = new Date("2026-12-07T10:00:00Z");
const HOUR_AGO = new Date(T0.getTime() - 3_600_000);
let feed: FakeFeed;
let userId: string;
let demo: string;
let real: string;
let n = 0;

const setPrice = (symbol: string, price: string | null, at: Date | null = HOUR_AGO) =>
  db.instrument.update({ where: { symbol }, data: { price, priceUpdatedAt: price === null ? null : at } });
const open = (extra: Partial<OpenTradeInput> = {}) =>
  openTrade(db, feed, {
    userId, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "120",
    idempotencyKey: `t-${++n}`, now: T0, ...extra,
  });
const held = async (accountId: string, symbol: string, bucket: "AVAILABLE" | "LOCKED" = "AVAILABLE") =>
  (await db.balance.findFirst({ where: { accountId, bucket, asset: { symbol } } }))?.amount.toFixed() ?? "0";

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  real = u.accountIds.REAL;
  await fund(demo, "USD", "1000");
  await fund(real, "USD", "1000");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000");
});

afterEach(() => vi.unstubAllEnvs());

describe("with the switch off", () => {
  it("off: still refuses a price older than 15 seconds and reads the feed", async () => {
    await setPrice("BTC", "50000");
    feed.failTickers = true;
    await expect(quoteForFill(db, feed, "BTC", T0)).rejects.toBeInstanceOf(PriceUnavailableError);
    expect(feed.tickerCalls).toBe(1);
    await expect(open()).rejects.toBeInstanceOf(PriceUnavailableError);
    expect(await db.trade.count()).toBe(0);
  });
});

describe("with the switch on", () => {
  beforeEach(() => vi.stubEnv("SIMULATION_MODE", "true"));

  it("on: never reads the feed", async () => {
    await setPrice("BTC", "50000");
    expect(await refreshQuotes(db, feed, T0)).toBe(true);
    await quoteForFill(db, feed, "BTC", T0);
    await open();
    await fund(demo, "BTC", "0.01");
    await convert(db, feed, { userId, mode: "DEMO", from: "USD", to: "BTC", amount: "100", idempotencyKey: "c-1", now: T0 });
    expect(feed.tickerCalls).toBe(0);
    expect(feed.candleCalls).toBe(0);
    // and the stored price is untouched by a refresh, even though the feed has another one
    feed.prices.set("BTCUSDT", "99999");
    await refreshQuotes(db, feed, T0);
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } })).price?.toFixed()).toBe("50000");
  });

  it("opens a trade at the admin price however old it is, on demo and real", async () => {
    await setPrice("BTC", "50123.5");
    for (const mode of ["DEMO", "REAL"] as const) {
      const { trade } = await open({ mode });
      expect(trade.entryPrice.toFixed()).toBe("50123.5");
    }
    expect(await held(demo, "USD", "LOCKED")).toBe("100");
    expect(await held(real, "USD", "LOCKED")).toBe("100");
  });

  it("refuses to open when the instrument has no price, and locks nothing", async () => {
    await setPrice("BTC", null);
    await expect(open()).rejects.toThrow(new PriceUnavailableError().message);
    expect(await db.trade.count()).toBe(0);
    expect(await held(demo, "USD", "LOCKED")).toBe("0");
    expect(await held(demo, "USD")).toBe("1000");
    expect(await db.ledgerEntry.count({ where: { type: "TRADE_OPEN" } })).toBe(0);
  });

  it("trades a stock at the price the admin sets, and still refuses to convert one", async () => {
    await setPrice("AAPL", "300");
    const { trade } = await open({ symbol: "AAPL" });
    expect(trade.entryPrice.toFixed()).toBe("300");
    await expect(convert(db, feed, { userId, mode: "DEMO", from: "USD", to: "AAPL", amount: "100", idempotencyKey: "c-s", now: T0 })).rejects.toThrow(
      "Stocks cannot be converted",
    );
    expect(await db.trade.count()).toBe(1);
  });

  it("converts at the admin prices of both assets, USD at exactly 1", async () => {
    await setPrice("BTC", "50000");
    await setPrice("ETH", "2500");
    await fund(demo, "BTC", "0.01");
    const { swap } = await convert(db, feed, { userId, mode: "DEMO", from: "BTC", to: "ETH", amount: "0.01", idempotencyKey: "c-2", now: T0 });
    expect(swap.fromPriceUsd.toFixed()).toBe("50000");
    expect(swap.toPriceUsd.toFixed()).toBe("2500");
    expect(swap.toAmount.toFixed()).toBe("0.2");
    const usd = await convert(db, feed, { userId, mode: "DEMO", from: "USD", to: "BTC", amount: "100", idempotencyKey: "c-3", now: T0 });
    expect(usd.swap.fromPriceUsd.toFixed()).toBe("1");
    expect(usd.swap.toAmount.toFixed()).toBe("0.002");
    expect(feed.tickerCalls).toBe(0);
  });

  it("refuses to convert into an asset whose instrument has no price", async () => {
    await setPrice("ETH", null);
    await expect(convert(db, feed, { userId, mode: "DEMO", from: "USD", to: "ETH", amount: "100", idempotencyKey: "c-4", now: T0 })).rejects.toBeInstanceOf(
      PriceUnavailableError,
    );
    expect(await db.swap.count()).toBe(0);
    expect(await held(demo, "USD")).toBe("1000");
  });
});
