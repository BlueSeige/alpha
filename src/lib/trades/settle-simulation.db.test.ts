import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reconcile } from "@/lib/ledger/reconcile";
import { openTrade, type OpenTradeInput } from "@/lib/trades/open";
import { closeTradeByUser, settleDue, settleTrade } from "@/lib/trades/settle";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1000);
let feed: FakeFeed;
let userId: string;
let demo: string;
let n = 0;

const setPrice = (price: string | null) =>
  db.instrument.update({ where: { symbol: "BTC" }, data: { price, priceUpdatedAt: price === null ? null : at(-3600) } });
const openBuy = async (extra: Partial<OpenTradeInput> = {}) =>
  (await openTrade(db, feed, {
    userId, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "120",
    idempotencyKey: `t-${++n}`, now: at(0), ...extra,
  })).trade;
const reload = (id: string) => db.trade.findUniqueOrThrow({ where: { id } });
const usd = async (bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId: demo, bucket, asset: { symbol: "USD" } } }))?.amount.toFixed() ?? "0";
const closeLegs = (id: string) => db.ledgerEntry.findMany({ where: { type: "TRADE_CLOSE", idempotencyKey: `trade:${id}:close` }, orderBy: { legIndex: "asc" } });

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  await fund(demo, "USD", "1000");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000");
});

afterEach(() => vi.unstubAllEnvs());

describe("settlement in simulation", () => {
  beforeEach(async () => {
    vi.stubEnv("SIMULATION_MODE", "true");
    await setPrice("50000");
  });

  it("settles an expired trade at the current admin price through the sweep, with no feed call", async () => {
    const trade = await openBuy();
    await setPrice("51000");
    expect(await settleDue(db, feed, { now: at(120) })).toEqual({ checked: 1, closed: 1, pending: 0 });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "EXPIRY", closedBy: null, simulated: false });
    expect(closed.exitPrice?.toFixed()).toBe("51000");
    expect(closed.pnl?.toFixed()).toBe("10");
    expect(closed.closedAt).toEqual(at(120));
    expect(await usd("AVAILABLE")).toBe("1010");
    expect(await usd("LOCKED")).toBe("0");
    expect((await closeLegs(trade.id)).map((leg) => [leg.bucket, leg.amount.toFixed()])).toEqual([["LOCKED", "-100"], ["AVAILABLE", "110"]]);
    expect(await reconcile(db, demo)).toEqual([]);
    expect(feed.tickerCalls).toBe(0);
    expect(feed.candleCalls).toBe(0);
  });

  it("closes at the stop-loss level when the current price is beyond it", async () => {
    const trade = await openBuy({ takeProfit: "52000", stopLoss: "49000" });
    await setPrice("48000");
    expect(await settleDue(db, feed, { now: at(10) })).toEqual({ checked: 1, closed: 1, pending: 0 });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ closeReason: "STOP_LOSS", closedAt: at(10) });
    expect(closed.exitPrice?.toFixed()).toBe("49000");
    expect(closed.pnl?.toFixed()).toBe("-10");
    expect(await usd("AVAILABLE")).toBe("990");
    expect(feed.candleCalls).toBe(0);
  });

  it("keeps a trade OPEN while its instrument has no price, and settles it later", async () => {
    const trade = await openBuy();
    await setPrice(null);
    expect(await settleDue(db, feed, { now: at(130) })).toEqual({ checked: 1, closed: 0, pending: 1 });
    expect(await settleTrade(db, feed, trade.id, at(130))).toBe("unavailable");
    expect((await reload(trade.id)).status).toBe("OPEN");
    expect(await usd("LOCKED")).toBe("100");
    await setPrice("52000");
    expect(await settleDue(db, feed, { now: at(900) })).toEqual({ checked: 1, closed: 1, pending: 0 });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ closeReason: "EXPIRY", closedAt: at(120) });
    expect(closed.exitPrice?.toFixed()).toBe("52000");
  });

  it("lets the owner close at the admin price", async () => {
    const trade = await openBuy();
    await setPrice("50500");
    const closed = await closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(30) });
    expect(closed).toMatchObject({ closeReason: "USER", closedBy: null });
    expect(closed.exitPrice?.toFixed()).toBe("50500");
    expect(closed.pnl?.toFixed()).toBe("5");
    expect(feed.tickerCalls).toBe(0);
    expect(feed.candleCalls).toBe(0);
  });

  it("refuses a user close while the instrument has no price", async () => {
    const trade = await openBuy();
    await setPrice(null);
    await expect(closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(30) })).rejects.toThrow("Price unavailable, try again in a moment");
    expect((await reload(trade.id)).status).toBe("OPEN");
  });

  it("settles once when the sweep and the owner close together", async () => {
    const trade = await openBuy();
    await setPrice("51000");
    const results = await Promise.allSettled([
      settleDue(db, feed, { now: at(200) }),
      closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(200) }),
      settleTrade(db, feed, trade.id, at(200)),
    ]);
    expect(results[0].status).toBe("fulfilled");
    expect((await closeLegs(trade.id)).length).toBe(2);
    expect(await usd("AVAILABLE")).toBe("1010");
    expect(await usd("LOCKED")).toBe("0");
    expect(await reconcile(db, demo)).toEqual([]);
  });
});

describe("settlement with the switch off", () => {
  it("with the switch off the same trade still waits for candles", async () => {
    await db.instrument.update({ where: { symbol: "BTC" }, data: { price: "50000", priceUpdatedAt: at(0) } });
    const trade = await openBuy();
    await db.instrument.update({ where: { symbol: "BTC" }, data: { price: "51000" } });
    // An expired trade, 2 seconds after expiry: the grace wait applies, and the candle feed is the source of truth.
    expect(await settleDue(db, feed, { now: at(122) })).toEqual({ checked: 1, closed: 0, pending: 1 });
    expect(await settleDue(db, feed, { now: at(130) })).toEqual({ checked: 1, closed: 0, pending: 1 }); // no candles: stays open
    expect(feed.candleCalls).toBeGreaterThan(0);
    expect((await reload(trade.id)).status).toBe("OPEN");
  });
});
