import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refreshQuotes } from "@/lib/markets/prices";
import { closeTradeByUser } from "@/lib/trades/settle";
import { openTrade } from "@/lib/trades/open";
import { getTicketData, listMarkets, listMyTrades, listSwaps, pricePayload, toggleWatch } from "@/lib/trades/queries";
import { convert } from "@/lib/trades/swap";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1000);
let feed: FakeFeed;
let userId: string;
let demo: string;
let n = 0;

const open = async (mode: "DEMO" | "REAL" = "DEMO") =>
  (await openTrade(db, feed, { userId, mode, symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "600", idempotencyKey: `q-${++n}`, now: at(0) })).trade;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  await fund(demo, "USD", "1000");
  await fund(u.accountIds.REAL, "USD", "1000");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000");
  feed.prices.set("ETHUSDT", "2500");
});

describe("listMarkets and toggleWatch", () => {
  it("lists enabled instruments with live or house prices, staleness and stars", async () => {
    await refreshQuotes(db, feed, at(0));
    await db.instrument.update({ where: { symbol: "XAU" }, data: { enabled: false } });
    expect(await toggleWatch(db, { userId, symbol: "ETH" })).toBe(true);
    const rows = await listMarkets(db, userId, at(5));
    expect(rows.map((row) => row.symbol)).toEqual(["BTC", "ETH", "EURUSD", "AAPL"]);
    expect(rows[0]).toMatchObject({ category: "CRYPTO", price: "50000", change24h: "1.5", stale: false, tradable: true, starred: false, feedSymbol: "BTCUSDT" });
    expect(rows[1]).toMatchObject({ starred: true });
    expect(rows[2]).toMatchObject({ price: null, stale: true }); // the feed did not price EURUSDT
    expect(rows[3]).toMatchObject({ category: "STOCK", feedSymbol: null, price: "343.98145", stale: false, tradable: true }); // the house generator at the catalog rate 345.71 minus 0.5%
    expect(rows[3].change24h).not.toBeNull();
    expect((await listMarkets(db, userId, at(30)))[0].stale).toBe(true);
  });

  it("toggles a star on and off and refuses an unknown symbol", async () => {
    expect(await toggleWatch(db, { userId, symbol: "BTC" })).toBe(true);
    expect(await toggleWatch(db, { userId, symbol: "BTC" })).toBe(false);
    expect(await db.watchlist.count()).toBe(0);
    await expect(toggleWatch(db, { userId, symbol: "NOPE" })).rejects.toThrow("Unknown instrument");
  });
});

describe("listMyTrades and pricePayload", () => {
  it("splits the active account's trades into open (with live P&L) and closed", async () => {
    const stillOpen = await open();
    const done = await open();
    await open("REAL");
    feed.prices.set("BTCUSDT", "51000");
    await closeTradeByUser(db, feed, { userId, tradeId: done.id, now: at(10) });
    const { open: openRows, closed } = await listMyTrades(db, userId, "DEMO", at(11));
    expect(openRows.map((row) => [row.reference, row.symbol, row.livePnl])).toEqual([[stillOpen.reference, "BTC", "10"]]);
    expect(closed.map((row) => [row.reference, row.closeReason, row.pnl, row.exitPrice])).toEqual([[done.reference, "USER", "10", "51000"]]);
    expect((await listMyTrades(db, userId, "REAL", at(11))).open).toHaveLength(1);
  });

  it("returns quotes for every enabled instrument and live P&L for the caller's open trades only", async () => {
    const mine = await open();
    const other = await createUser();
    await fund(other.accountIds.DEMO, "USD", "100");
    await openTrade(db, feed, { userId: other.user.id, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "10", leverage: "1", durationSeconds: "600", idempotencyKey: "other", now: at(0) });
    const payload = await pricePayload(db, userId, "DEMO", at(2));
    expect(payload.instruments.BTC).toEqual({ price: "50000", change24h: "1.5", stale: false });
    expect(payload.instruments.AAPL).toMatchObject({ stale: false }); // the house generator prices it without a feed
    expect(Number(payload.instruments.AAPL?.price)).toBeGreaterThanOrEqual(343.98145); // the house range around the catalog rate 345.71
    expect(Number(payload.instruments.AAPL?.price)).toBeLessThanOrEqual(347.43855);
    expect(payload.openIds).toEqual([mine.id]);
    expect(payload.trades).toEqual({ [mine.id]: { pnl: "0" } });
  });
});

describe("getTicketData and listSwaps", () => {
  it("offers every tradable instrument and convertible assets with balances", async () => {
    await refreshQuotes(db, feed, at(0));
    await fund(demo, "BTC", "0.5");
    const data = await getTicketData(db, userId, "DEMO", at(1));
    expect(data.usdAvailable).toBe("1000");
    expect(data.instruments.map((i) => i.symbol)).toEqual(["BTC", "ETH", "EURUSD", "XAU", "AAPL"]);
    expect(data.instruments.find((i) => i.symbol === "AAPL")).toMatchObject({ category: "STOCK", feedSymbol: null, price: "343.98145", stale: false });
    expect(data.convertAssets.map((a) => a.symbol).sort()).toEqual(["BTC", "ETH", "USD", "USDT"]);
    expect(data.convertAssets.find((a) => a.symbol === "BTC")).toMatchObject({ available: "0.5", priceUsd: "50000", quoteSymbol: "BTC", scale: 8 });
    expect(data.convertAssets.find((a) => a.symbol === "USD")).toMatchObject({ available: "1000", priceUsd: "1", quoteSymbol: null });
  });

  it("lists the active account's swaps, newest first", async () => {
    await convert(db, feed, { userId, mode: "DEMO", from: "USD", to: "BTC", amount: "100", idempotencyKey: "s1", now: at(0) });
    await convert(db, feed, { userId, mode: "DEMO", from: "USD", to: "ETH", amount: "50", idempotencyKey: "s2", now: at(1) });
    const rows = await listSwaps(db, userId, "DEMO");
    expect(rows.map((row) => [row.from, row.to, row.fromAmount, row.toAmount])).toEqual([["USD", "ETH", "50", "0.02"], ["USD", "BTC", "100", "0.002"]]);
    expect(await listSwaps(db, userId, "REAL")).toEqual([]);
  });
});

describe("simulation mode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("in simulation an admin price never goes stale and live P&L uses it", async () => {
    vi.stubEnv("SIMULATION_MODE", "true");
    await db.instrument.update({ where: { symbol: "BTC" }, data: { price: "50000", priceUpdatedAt: at(0) } });
    const mine = await open();
    await db.instrument.update({ where: { symbol: "BTC" }, data: { price: "51000" } });
    const later = at(3 * 24 * 3600);
    const btc = (await listMarkets(db, userId, later)).find((row) => row.symbol === "BTC");
    expect(btc).toMatchObject({ price: "51000", stale: false, tradable: true });
    const { open: openRows } = await listMyTrades(db, userId, "DEMO", later);
    expect(openRows.map((row) => [row.id, row.livePnl])).toEqual([[mine.id, "10"]]);
    const payload = await pricePayload(db, userId, "DEMO", later);
    expect(payload.instruments.BTC).toMatchObject({ price: "51000", stale: false });
    expect(payload.trades).toEqual({ [mine.id]: { pnl: "10" } });
    const ticket = await getTicketData(db, userId, "DEMO", later);
    expect(ticket.instruments.find((i) => i.symbol === "BTC")).toMatchObject({ price: "51000", stale: false });
    expect(ticket.convertAssets.find((a) => a.symbol === "BTC")?.priceUsd).toBe("51000");
    expect(feed.tickerCalls).toBe(0);
  });

  it("with the switch off the same old price is stale and has no live P&L", async () => {
    await db.instrument.update({ where: { symbol: "BTC" }, data: { price: "50000", priceUpdatedAt: at(0) } });
    const later = at(3 * 24 * 3600);
    expect((await listMarkets(db, userId, later)).find((row) => row.symbol === "BTC")).toMatchObject({ stale: true });
    expect((await pricePayload(db, userId, "DEMO", later)).instruments.BTC.stale).toBe(true);
  });
});
