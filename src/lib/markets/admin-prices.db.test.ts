import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reconcile } from "@/lib/ledger/reconcile";
import { listInstrumentPrices, listPriceChanges, loadMarketPrices, LOAD_FAILED, setInstrumentPrice } from "@/lib/markets/admin-prices";
import { openTrade, type OpenTradeInput } from "@/lib/trades/open";
import { settleDue } from "@/lib/trades/settle";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1000);
const HOUR = 3600;
let feed: FakeFeed;
let admin: string;
let userId: string;
let demo: string;
let n = 0;

const set = (symbol: string, price: string, seconds = 0, reason = "Scene change") =>
  setInstrumentPrice(db, { actorId: admin, symbol, price, reason, now: at(seconds) });
const seedPrice = (symbol: string, price: string) =>
  db.instrument.update({ where: { symbol }, data: { price, priceUpdatedAt: at(-HOUR) } });
const openTradeOn = async (extra: Partial<OpenTradeInput> = {}) =>
  (await openTrade(db, feed, {
    userId, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "120",
    idempotencyKey: `p-${++n}`, now: at(0), ...extra,
  })).trade;
const reload = (id: string) => db.trade.findUniqueOrThrow({ where: { id } });
const usd = async (bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId: demo, bucket, asset: { symbol: "USD" } } }))?.amount.toFixed() ?? "0";
const nothingWritten = async () => {
  expect(await db.instrumentPriceChange.count()).toBe(0);
  expect(await db.auditLog.count()).toBe(0);
  expect(await db.notification.count()).toBe(0);
  expect(await db.ledgerEntry.count({ where: { type: { not: "ADMIN_ADJUSTMENT" } } })).toBe(0); // the test funding is the only entry
};

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "51000");
  feed.prices.set("ETHUSDT", "2500");
});

afterEach(() => vi.unstubAllEnvs());

it("off: setting and loading prices are refused and write nothing", async () => {
  await seedPrice("BTC", "50000");
  await expect(set("BTC", "51000")).rejects.toThrow("This is only available in simulation mode");
  await expect(loadMarketPrices(db, feed, { actorId: admin, reason: "x" })).rejects.toThrow("This is only available in simulation mode");
  expect(feed.tickerCalls).toBe(0);
  expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } })).price?.toFixed()).toBe("50000");
  await nothingWritten();
});

describe("in simulation", () => {
  beforeEach(async () => {
    vi.stubEnv("SIMULATION_MODE", "true");
    await seedPrice("BTC", "50000");
    await fund(demo, "USD", "1000");
  });

  it("sets a price with history, audit and the linked asset", async () => {
    const write = await set("btc", "51000");
    expect(write).toEqual({ symbol: "BTC", oldPrice: "50000", newPrice: "51000", closed: [] });
    const btc = await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } });
    expect(btc.price?.toFixed()).toBe("51000");
    expect(btc.priceUpdatedAt).toEqual(at(0));
    const asset = await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } });
    expect(asset).toMatchObject({ priceSource: "SIMULATION", priceUpdatedAt: at(0) });
    expect(asset.priceUsd.toFixed()).toBe("51000");
    expect((await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } })).priceUsd.toFixed()).toBe("1");
    const history = await db.instrumentPriceChange.findMany();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ source: "ADMIN", actorId: admin, reason: "Scene change", createdAt: at(0) });
    expect([history[0].oldPrice?.toFixed(), history[0].newPrice.toFixed()]).toEqual(["50000", "51000"]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "instrument.price_set" } });
    expect(audit).toMatchObject({ actorId: admin, targetType: "Instrument", targetId: btc.id });
    expect(audit.meta).toEqual({ symbol: "BTC", oldPrice: "50000", newPrice: "51000", reason: "Scene change", source: "ADMIN", closedTrades: 0 });
    expect(await db.notification.count()).toBe(0);
    expect(feed.tickerCalls).toBe(0);
  });

  it("derives the 24h change from the admin history", async () => {
    await set("BTC", "51000", 0);
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } })).change24h?.toFixed()).toBe("2"); // vs the replaced price
    await set("BTC", "52000", 600);
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } })).change24h?.toFixed()).toBe("4"); // vs the price 24h ago
    await set("BTC", "53000", 25 * HOUR);
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } })).change24h?.toFixed()).toBe("1.92307692"); // history older than a day is ignored
    await set("ETH", "2500", 0); // the first price ever: no base
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "ETH" } })).change24h?.toFixed()).toBe("0");
  });

  it("refuses an unchanged price, an unknown symbol, a bad price and a missing reason, and accepts a stock price", async () => {
    await expect(set("BTC", "50000")).rejects.toThrow("The price is unchanged");
    await expect(set("NOPE", "100")).rejects.toThrow("Unknown instrument");
    for (const bad of ["", "abc", "1e5", "-5", "0"]) await expect(set("BTC", bad)).rejects.toThrow("Enter a price greater than zero");
    await expect(set("BTC", "1.0000000000000000001")).rejects.toThrow("The price has too many decimal places (maximum 18)");
    await expect(set("BTC", "1000000000000000")).rejects.toThrow("The price is too large");
    await expect(set("BTC", "51000", 0, "  ")).rejects.toThrow("A reason is required");
    await expect(set("BTC", "51000", 0, "x".repeat(501))).rejects.toThrow("The reason is too long (maximum 500 characters)");
    await nothingWritten();
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } })).price?.toFixed()).toBe("50000");
    expect(await set("AAPL", "100", 0, "A stock the admin prices")).toEqual({ symbol: "AAPL", oldPrice: null, newPrice: "100", closed: [] });
  });

  it("a new price closes crossed take-profit and stop-loss trades at their level and leaves the rest open", async () => {
    const a = await openTradeOn({ takeProfit: "52000", stopLoss: "49000" });
    const b = await openTradeOn({ takeProfit: "56000", stopLoss: "45000" });
    const c = await openTradeOn({ direction: "SELL", takeProfit: "49000", stopLoss: "51500" });
    const write = await set("BTC", "52500", 10);
    expect(write.closed).toEqual(expect.arrayContaining([{ reference: a.reference, reason: "TAKE_PROFIT" }, { reference: c.reference, reason: "STOP_LOSS" }]));
    expect(write.closed).toHaveLength(2);
    expect(await reload(a.id)).toMatchObject({ status: "CLOSED", closeReason: "TAKE_PROFIT", closedBy: null, simulated: false, closedAt: at(10) });
    expect((await reload(a.id)).exitPrice?.toFixed()).toBe("52000");
    expect((await reload(a.id)).pnl?.toFixed()).toBe("20");
    expect(await reload(c.id)).toMatchObject({ status: "CLOSED", closeReason: "STOP_LOSS" });
    expect((await reload(c.id)).exitPrice?.toFixed()).toBe("51500");
    expect((await reload(c.id)).pnl?.toFixed()).toBe("-15");
    expect((await reload(b.id)).status).toBe("OPEN");
    expect(await usd("LOCKED")).toBe("100");
    expect(await usd("AVAILABLE")).toBe(String(1000 - 300 + 120 + 85));
    expect(await db.notification.count()).toBe(0);
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "instrument.price_set" } })).meta).toMatchObject({ closedTrades: 2 });
    await set("BTC", "40000", 20);
    expect(await reload(b.id)).toMatchObject({ status: "CLOSED", closeReason: "STOP_LOSS" });
    expect((await reload(b.id)).exitPrice?.toFixed()).toBe("45000");
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("settles expired trades at the old price before applying the new one", async () => {
    const buy = await openTradeOn();
    const sell = await openTradeOn({ direction: "SELL", stopLoss: "50500" });
    const write = await set("BTC", "60000", 300); // both expired at +120s; 60000 crosses the sell's stop-loss, which no longer applies
    expect(write.closed.map((row) => row.reason)).toEqual(["EXPIRY", "EXPIRY"]);
    for (const trade of [buy, sell]) {
      const closed = await reload(trade.id);
      expect(closed).toMatchObject({ closeReason: "EXPIRY", closedAt: at(120), closedBy: null, simulated: false });
      expect(closed.exitPrice?.toFixed()).toBe("50000");
      expect(closed.pnl?.toFixed()).toBe("0");
    }
    expect(await usd("AVAILABLE")).toBe("1000");
    expect(await usd("LOCKED")).toBe("0");
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("a price write and the sweep settle an expired trade once", async () => {
    const trade = await openTradeOn();
    const results = await Promise.allSettled([set("BTC", "60000", 300), settleDue(db, feed, { now: at(300) })]);
    expect(results[0].status).toBe("fulfilled");
    expect(results[1].status).toBe("fulfilled");
    const closed = await reload(trade.id);
    expect(closed.closeReason).toBe("EXPIRY");
    expect(closed.exitPrice?.toFixed()).toBe("50000");
    expect(await db.ledgerEntry.count({ where: { type: "TRADE_CLOSE", idempotencyKey: `trade:${trade.id}:close` } })).toBe(2);
    expect(await usd("AVAILABLE")).toBe("1000");
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("loads market prices once, skipping missing and unchanged ones", async () => {
    await seedPrice("ETH", "2500"); // same as the feed
    const result = await loadMarketPrices(db, feed, { actorId: admin, reason: "Start of term", now: at(5) });
    expect(result).toEqual({ updated: 2, unchanged: 1, missing: ["EURUSD", "XAU"], closedTrades: 0 }); // BTC from the feed, AAPL from the house generator
    expect(feed.tickerCalls).toBe(1);
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } })).price?.toFixed()).toBe("51000");
    const history = await db.instrumentPriceChange.findMany();
    expect(history).toHaveLength(2);
    for (const row of history) expect(row).toMatchObject({ source: "LOAD", actorId: admin, reason: "Start of term" });
    expect(await db.auditLog.count({ where: { action: "instrument.price_set" } })).toBe(2);
    expect((await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } })).priceSource).toBe("SIMULATION");
    // pressing it again updates only the house price, which moved
    expect(await loadMarketPrices(db, feed, { actorId: admin, reason: "again", now: at(6) })).toMatchObject({ updated: 1, unchanged: 2 });
  });

  it("a failed load changes nothing", async () => {
    feed.failTickers = true;
    await expect(loadMarketPrices(db, feed, { actorId: admin, reason: "x", now: at(5) })).rejects.toThrow(LOAD_FAILED);
    await nothingWritten();
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } })).price?.toFixed()).toBe("50000");
  });

  it("lists prices and changes for an administrator", async () => {
    await openTradeOn();
    await set("BTC", "50500", 1);
    await set("BTC", "50600", 2);
    await set("ETH", "2500", 3);
    const rows = await listInstrumentPrices(db, admin);
    expect(rows.map((row) => row.symbol)).toEqual(["BTC", "ETH", "AAPL", "EURUSD", "XAU"]);
    expect(rows[0]).toMatchObject({ symbol: "BTC", price: "50600", openTrades: 1 });
    expect((await listPriceChanges(db, admin)).map((row) => [row.symbol, row.newPrice])).toEqual([["ETH", "2500"], ["BTC", "50600"], ["BTC", "50500"]]);
    const btc = await listPriceChanges(db, admin, { symbol: "btc", take: 1 });
    expect(btc).toHaveLength(1);
    expect(btc[0]).toMatchObject({ symbol: "BTC", oldPrice: "50500", actorId: admin });
    expect(btc[0].actorName).toBeTruthy();
  });
});
