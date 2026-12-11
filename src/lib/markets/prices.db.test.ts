import { beforeEach, describe, expect, it } from "vitest";
import { NotFoundError } from "@/lib/ledger/errors";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { assetUsdPrice, quoteForFill, refreshQuotes } from "@/lib/markets/prices";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = new Date("2026-12-07T10:00:00Z");
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);
let feed: FakeFeed;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000.5");
  feed.prices.set("ETHUSDT", "2500");
  feed.prices.set("EURUSDT", "1.08");
});

describe("refreshQuotes", () => {
  it("stores the price, the change and the read time on the instrument and on its asset", async () => {
    expect(await refreshQuotes(db, feed, T0)).toBe(true);
    const btc = await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } });
    expect(btc.price?.toFixed()).toBe("50000.5");
    expect(btc.change24h?.toFixed()).toBe("1.5");
    expect(btc.priceUpdatedAt).toEqual(T0);
    const asset = await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } });
    expect(asset).toMatchObject({ priceSource: "FEED" });
    expect(asset.priceUsd.toFixed()).toBe("50000.5");
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "XAU" } })).price).toBeNull(); // not returned by the feed
    const aapl = await db.instrument.findUniqueOrThrow({ where: { symbol: "AAPL" } });
    expect(aapl.price?.toFixed()).toBe("343.98145"); // the house generator at the catalog rate 345.71 minus 0.5%
    expect((await db.asset.findUniqueOrThrow({ where: { symbol: "AAPL" } })).priceSource).toBe("HOUSE");
  });

  it("asks the feed at most once per 3 seconds", async () => {
    await refreshQuotes(db, feed, T0);
    await refreshQuotes(db, feed, at(2));
    expect(feed.tickerCalls).toBe(1);
    await refreshQuotes(db, feed, at(3));
    expect(feed.tickerCalls).toBe(2);
  });

  it("keeps the last good price when the feed is down, and reports the failure", async () => {
    await refreshQuotes(db, feed, T0);
    feed.failTickers = true;
    expect(await refreshQuotes(db, feed, at(10))).toBe(false);
    const btc = await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } });
    expect(btc.price?.toFixed()).toBe("50000.5");
    expect(btc.priceUpdatedAt).toEqual(T0);
  });
});

describe("quoteForFill", () => {
  it("returns a freshly read price", async () => {
    const { instrument, price } = await quoteForFill(db, feed, "BTC", T0);
    expect(instrument.symbol).toBe("BTC");
    expect(price.toFixed()).toBe("50000.5");
  });

  it("allows the last good price while it is at most 15 seconds old, and refuses it after", async () => {
    await refreshQuotes(db, feed, T0);
    feed.failTickers = true;
    expect((await quoteForFill(db, feed, "BTC", at(15))).price.toFixed()).toBe("50000.5");
    await expect(quoteForFill(db, feed, "BTC", at(16))).rejects.toThrow(PriceUnavailableError);
    await expect(quoteForFill(db, feed, "BTC", at(16))).rejects.toThrow("Price unavailable, try again in a moment");
  });

  it("refuses an instrument the feed does not list", async () => {
    await expect(quoteForFill(db, feed, "XAU", T0)).rejects.toThrow(PriceUnavailableError);
  });

  it("quotes a stock with the platform's own generator, and refuses a disabled instrument and an unknown symbol", async () => {
    const { instrument, price } = await quoteForFill(db, feed, "AAPL", T0);
    expect(instrument.symbol).toBe("AAPL");
    expect(price.toFixed()).toBe("343.98145"); // the house generator at the catalog rate 345.71 minus 0.5%
    await db.instrument.update({ where: { symbol: "ETH" }, data: { enabled: false } });
    await expect(quoteForFill(db, feed, "ETH", T0)).rejects.toThrow("ETH cannot be traded");
    await expect(quoteForFill(db, feed, "NOPE", T0)).rejects.toThrow(NotFoundError);
  });
});

describe("assetUsdPrice", () => {
  const asset = (symbol: string) => db.asset.findUniqueOrThrow({ where: { symbol } });

  it("prices USD and USDT at exactly 1 and a crypto from its fresh instrument", async () => {
    await refreshQuotes(db, feed, T0);
    expect((await assetUsdPrice(db, await asset("USD"), T0)).toFixed()).toBe("1");
    expect((await assetUsdPrice(db, await asset("USDT"), T0)).toFixed()).toBe("1");
    expect((await assetUsdPrice(db, await asset("BTC"), T0)).toFixed()).toBe("50000.5");
  });

  it("prices a stock from its house price, and refuses an asset without a live price and a stale quote", async () => {
    await refreshQuotes(db, feed, T0);
    expect((await assetUsdPrice(db, await asset("AAPL"), T0)).toFixed()).toBe("343.98145");
    await expect(assetUsdPrice(db, await asset("USDC"), T0)).rejects.toThrow("USDC has no live price and cannot be converted");
    await expect(assetUsdPrice(db, await asset("ETH"), at(20))).rejects.toThrow(PriceUnavailableError);
  });
});
