import { beforeEach, describe, expect, it, vi } from "vitest";
import { restrictUser } from "@/lib/admin/restrictions";
import { NotFoundError } from "@/lib/ledger/errors";
import { reconcile } from "@/lib/ledger/reconcile";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { FeedError, INTERVAL_MS, type Interval, type PriceFeed } from "@/lib/markets/types";
import { openTrade, type OpenTradeInput } from "@/lib/trades/open";
import { closeTradeByUser, settleDue, settleTrade, settleUserLazily } from "@/lib/trades/settle";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = Date.parse("2026-12-07T10:00:00Z"); // a whole minute
const at = (seconds: number) => new Date(T0 + seconds * 1000);
let feed: FakeFeed;
let admin: string;
let userId: string;
let demo: string;
let n = 0;

const usd = async (bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId: demo, bucket, asset: { symbol: "USD" } } }))?.amount.toFixed() ?? "0";
const openBuy = async (extra: Partial<OpenTradeInput> = {}) =>
  (await openTrade(db, feed, {
    userId, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "120",
    idempotencyKey: `t-${++n}`, now: at(0), ...extra,
  })).trade;
const reload = (id: string) => db.trade.findUniqueOrThrow({ where: { id } });
const closeLegs = (id: string) =>
  db.ledgerEntry.findMany({ where: { type: "TRADE_CLOSE", idempotencyKey: `trade:${id}:close` }, orderBy: { legIndex: "asc" } });

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  await fund(demo, "USD", "1000");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000");
});

describe("expiry", () => {
  it("closes at the open of the 1-second candle at the expiry moment and credits stake plus P&L", async () => {
    const trade = await openBuy();
    feed.candle("BTCUSDT", "1s", T0 + 119_000, "50900");
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "51000", "51200", "50950", "51100");
    expect(await settleDue(db, feed, { now: at(130) })).toEqual({ checked: 1, closed: 1, pending: 0 });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "EXPIRY", closedBy: null, simulated: false });
    expect(closed.exitPrice?.toFixed()).toBe("51000");
    expect(closed.pnl?.toFixed()).toBe("10");
    expect(closed.closedAt).toEqual(at(120));
    expect(await usd("AVAILABLE")).toBe("1010");
    expect(await usd("LOCKED")).toBe("0");
    expect((await closeLegs(trade.id)).map((leg) => [leg.bucket, leg.amount.toFixed()])).toEqual([["LOCKED", "-100"], ["AVAILABLE", "110"]]);
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("waits a few seconds after expiry for the candle to be published", async () => {
    const trade = await openBuy();
    expect(await settleDue(db, feed, { now: at(122) })).toEqual({ checked: 1, closed: 0, pending: 1 });
    expect((await reload(trade.id)).status).toBe("OPEN");
    expect(feed.candleCalls).toBe(0);
  });

  it("uses the last traded price before the moment when that second had no trades", async () => {
    const trade = await openBuy();
    feed.candle("BTCUSDT", "1s", T0 + 118_000, "50400", "50500", "50400", "50500");
    await settleDue(db, feed, { now: at(130) });
    expect((await reload(trade.id)).exitPrice?.toFixed()).toBe("50500");
  });

  it("stays open while the candle history is down, then settles at the price at expiry, not the price at the retry", async () => {
    const trade = await openBuy();
    feed.failCandles = true;
    expect(await settleDue(db, feed, { now: at(130) })).toEqual({ checked: 1, closed: 0, pending: 1 });
    expect((await reload(trade.id)).status).toBe("OPEN");
    expect(await usd("LOCKED")).toBe("100");
    feed.failCandles = false;
    feed.prices.set("BTCUSDT", "60000");
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "51000");
    await settleDue(db, feed, { now: at(900) });
    const closed = await reload(trade.id);
    expect(closed.exitPrice?.toFixed()).toBe("51000");
    expect(closed.closedAt).toEqual(at(120));
  });

  it("stays open when nothing at all is known about the expiry moment", async () => {
    const trade = await openBuy();
    expect(await settleTrade(db, feed, trade.id, at(130))).toBe("unavailable");
    expect((await reload(trade.id)).status).toBe("OPEN");
  });
});

describe("take-profit and stop-loss", () => {
  it("lets a take-profit touched before expiry win over the expiry price", async () => {
    const trade = await openBuy({ takeProfit: "50500", stopLoss: "49000" });
    feed.candle("BTCUSDT", "1m", T0, "50000", "50100", "49900", "50050");
    feed.candle("BTCUSDT", "1m", T0 + 60_000, "50050", "50600", "50000", "50550");
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "52000");
    await settleDue(db, feed, { now: at(130) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ closeReason: "TAKE_PROFIT" });
    expect(closed.exitPrice?.toFixed()).toBe("50500");
    expect(closed.pnl?.toFixed()).toBe("5");
    expect(closed.closedAt).toEqual(at(60));
    expect(await usd("AVAILABLE")).toBe("1005");
  });

  it("lets the stop-loss win when both are touched inside one candle", async () => {
    const trade = await openBuy({ takeProfit: "50500", stopLoss: "49000" });
    feed.candle("BTCUSDT", "1m", T0, "50000");
    feed.candle("BTCUSDT", "1m", T0 + 60_000, "50000", "50600", "48900", "50000");
    await settleDue(db, feed, { now: at(130) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ closeReason: "STOP_LOSS" });
    expect(closed.exitPrice?.toFixed()).toBe("49000");
    expect(closed.pnl?.toFixed()).toBe("-10");
    expect(await usd("AVAILABLE")).toBe("990");
  });

  it("closes an unexpired trade as soon as a touch is found, using 1-second candles for the current minute", async () => {
    const trade = await openBuy({ takeProfit: "50500" });
    feed.candle("BTCUSDT", "1m", T0, "50000");
    feed.candle("BTCUSDT", "1s", T0 + 70_000, "50300", "50510", "50300", "50400");
    await settleDue(db, feed, { now: at(90) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ closeReason: "TAKE_PROFIT" });
    expect(closed.closedAt).toEqual(at(70));
  });

  it("ignores a touch that happened before the trade opened", async () => {
    const trade = await openBuy({ takeProfit: "50500", now: new Date(T0 + 30_500) });
    feed.candle("BTCUSDT", "1m", T0, "50000", "50600", "50000", "50000"); // the opening minute, mostly before the trade
    feed.flat("BTCUSDT", "1s", T0 + 31_000, T0 + 50_000, "50000");
    expect(await settleTrade(db, feed, trade.id, at(50))).toBe("open");
    expect((await reload(trade.id)).status).toBe("OPEN");
  });
});

describe("the stake cap", () => {
  it("settles a 100x loss of more than the stake at exactly minus the stake, posting no zero leg", async () => {
    const trade = await openBuy({ leverage: "100" });
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "49000"); // -2% at 100x is -200%
    await settleDue(db, feed, { now: at(130) });
    expect((await reload(trade.id)).pnl?.toFixed()).toBe("-100");
    expect(await usd("AVAILABLE")).toBe("900");
    expect(await usd("LOCKED")).toBe("0");
    expect((await closeLegs(trade.id)).map((leg) => [leg.bucket, leg.amount.toFixed()])).toEqual([["LOCKED", "-100"]]);
    expect(await reconcile(db, demo)).toEqual([]);
  });
});

describe("simultaneous closes", () => {
  it("settles once when the sweep runs twice at the same time", async () => {
    const trade = await openBuy();
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "51000");
    const results = await Promise.all([settleTrade(db, feed, trade.id, at(130)), settleTrade(db, feed, trade.id, at(130))]);
    expect(results.sort()).toEqual(["already-closed", "closed"]);
    expect(await closeLegs(trade.id)).toHaveLength(2);
    expect(await usd("AVAILABLE")).toBe("1010");
  });

  it("lets one of two simultaneous user closes win; the other is told the trade is already closed", async () => {
    const trade = await openBuy();
    feed.prices.set("BTCUSDT", "50500");
    const results = await Promise.allSettled([
      closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(30) }),
      closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(30) }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(String((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason)).toContain("This trade is already closed");
    expect(await closeLegs(trade.id)).toHaveLength(2);
    expect(await usd("AVAILABLE")).toBe("1005");
  });
});

describe("closeTradeByUser", () => {
  it("closes at the current live price", async () => {
    const trade = await openBuy({ direction: "SELL" });
    feed.prices.set("BTCUSDT", "49500");
    const closed = await closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(30) });
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "USER", closedBy: null });
    expect(closed.exitPrice?.toFixed()).toBe("49500");
    expect(closed.pnl?.toFixed()).toBe("5");
    expect(closed.closedAt).toEqual(at(30));
    const leg = (await closeLegs(trade.id))[0];
    expect(leg.actorId).toBe(userId);
  });

  it("refuses someone else's trade and an unknown id with the same message", async () => {
    const trade = await openBuy();
    const other = await createUser();
    await expect(closeTradeByUser(db, feed, { userId: other.user.id, tradeId: trade.id, now: at(30) })).rejects.toThrow(NotFoundError);
    await expect(closeTradeByUser(db, feed, { userId, tradeId: "nope", now: at(30) })).rejects.toThrow("Unknown trade");
  });

  it("settles an expired trade at its expiry price instead of closing it at today's price", async () => {
    const trade = await openBuy();
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "51000");
    feed.prices.set("BTCUSDT", "40000");
    await expect(closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(300) })).rejects.toThrow("This trade had already closed (Expired)");
    expect((await reload(trade.id)).exitPrice?.toFixed()).toBe("51000");
  });

  it("refuses without a fresh price and keeps the trade open", async () => {
    const trade = await openBuy();
    feed.failTickers = true;
    await expect(closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(60) })).rejects.toThrow(PriceUnavailableError);
    expect((await reload(trade.id)).status).toBe("OPEN");
  });

  it("still lets a user whose trading is locked close a trade", async () => {
    const trade = await openBuy();
    await restrictUser(db, { actorId: admin, userId, kind: "TRADING_LOCKED", reason: "risk review" });
    feed.prices.set("BTCUSDT", "50000");
    const closed = await closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(30) });
    expect(closed.status).toBe("CLOSED");
  });
});

describe("settleDue and settleUserLazily", () => {
  it("does not ask the feed about unexpired trades without targets", async () => {
    await openBuy();
    expect(await settleDue(db, feed, { now: at(60) })).toEqual({ checked: 0, closed: 0, pending: 0 });
    expect(feed.candleCalls).toBe(0);
  });

  it("runs at most once per user every 5 seconds", async () => {
    await openBuy();
    feed.failCandles = true;
    await settleUserLazily(db, feed, userId, at(130));
    await settleUserLazily(db, feed, userId, at(133));
    expect(feed.candleCalls).toBe(1);
    await settleUserLazily(db, feed, userId, at(135));
    expect(feed.candleCalls).toBe(2);
  });
});

/** A feed that refuses what Binance refuses: an empty window and a window of more candles than one call can page. */
function strictFeed(inner: FakeFeed) {
  const windows: { interval: Interval; start: number; end: number }[] = [];
  const strict: PriceFeed = {
    name: "test",
    tickers: (symbols) => inner.tickers(symbols),
    async candles(symbol, interval, startMs, endMs) {
      windows.push({ interval, start: startMs, end: endMs });
      if (!(startMs < endMs)) throw new FeedError("invalid candle window");
      if (Math.ceil((endMs - startMs) / INTERVAL_MS[interval]) > 5000) throw new FeedError("Too many candles requested");
      return inner.candles(symbol, interval, startMs, endMs);
    },
  };
  return { strict, windows };
}

describe("candle windows and stale history", () => {
  it("never asks the feed for an empty or oversize window, and keeps a trade open on a feed error", async () => {
    const short = await openBuy({ takeProfit: "90000", now: at(1) });
    const day = await openBuy({ durationSeconds: "86400", takeProfit: "90000", now: new Date(T0 + 30_500) });
    const { strict, windows } = strictFeed(feed);
    for (const seconds of [1, 2, 31, 61, 90, 3_600, 86_430, 86_431, 86_436, 90_000]) {
      await settleDue(db, strict, { now: at(seconds) });
    }
    expect(windows.length).toBeGreaterThan(5);
    for (const window of windows) {
      expect(window.start).toBeLessThan(window.end);
      expect(Math.ceil((window.end - window.start) / INTERVAL_MS[window.interval])).toBeLessThanOrEqual(5000);
    }
    expect((await reload(day.id)).status).toBe("OPEN");
    expect((await reload(short.id)).status).toBe("OPEN");
    expect(await usd("LOCKED")).toBe("200");
  });

  it("does not settle on a price older than the lookback", async () => {
    const trade = await openBuy();
    feed.candle("BTCUSDT", "1s", T0 + 50_000, "51000"); // 70 seconds before expiry
    feed.candle("BTCUSDT", "1m", T0 - 7_200_000, "51000"); // two hours before
    expect(await settleTrade(db, feed, trade.id, at(130))).toBe("unavailable");
    expect((await reload(trade.id)).status).toBe("OPEN");
    expect(await usd("LOCKED")).toBe("100");
  });

  it("falls back to a one-minute candle shortly before expiry when the last minute had no 1-second candle", async () => {
    const trade = await openBuy();
    feed.candle("BTCUSDT", "1m", T0 + 60_000, "50700", "50800", "50600", "50750"); // the minute before expiry
    expect(await settleTrade(db, feed, trade.id, at(130))).toBe("closed");
    expect((await reload(trade.id)).exitPrice?.toFixed()).toBe("50750");
  });
});

describe("an expired trade with a stop-loss", () => {
  it("stays open with its stake locked while the candle history is down, never settled at expiry", async () => {
    const trade = await openBuy({ stopLoss: "49000" });
    feed.failCandles = true;
    expect(await settleTrade(db, feed, trade.id, at(130))).toBe("unavailable");
    expect(await settleDue(db, feed, { now: at(130) })).toEqual({ checked: 1, closed: 0, pending: 1 });
    expect((await reload(trade.id)).status).toBe("OPEN");
    expect(await usd("LOCKED")).toBe("100");
    expect(await closeLegs(trade.id)).toHaveLength(0);
  });
});

/** A small seeded generator, so a "random" sweep order is the same on every run. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("a sweep cannot be starved by trades that never settle", () => {
  it("reaches a settleable trade behind 120 older unsettleable ones, and warns once per sweep with a count", async () => {
    const ghost = await db.instrument.create({ data: { symbol: "GHOST", name: "Ghost", category: "CRYPTO", feedSymbol: null } });
    const stuckUser = await createUser();
    await db.trade.createMany({
      data: Array.from({ length: 120 }, (_, i) => ({
        reference: `STUCK-${i}`, userId: stuckUser.user.id, accountId: stuckUser.accountIds.DEMO, instrumentId: ghost.id, direction: "BUY" as const, stake: "1", leverage: 5,
        durationSeconds: 120, entryPrice: "1", openedAt: at(-10), expiresAt: at(110), idempotencyKey: `stuck-${i}`,
      })),
    });
    const good = await openBuy(); // expires after all the stuck ones, so it is last in due order
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "51000");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const random = seeded(7);
      const now = at(7_200); // all of them expired more than an hour ago
      let sweeps = 0;
      let first: { checked: number } | null = null;
      while ((await reload(good.id)).status === "OPEN" && sweeps < 6) {
        const result = await settleDue(db, feed, { now, random });
        first ??= result;
        sweeps += 1;
      }
      expect((await reload(good.id)).status).toBe("CLOSED");
      expect(first?.checked).toBe(100);
      const warnings = warn.mock.calls.filter(([message]) => String(message).includes("still cannot be settled"));
      expect(warnings).toHaveLength(sweeps);
      expect(String(warnings[0][0])).toMatch(/^\[trades\] \d+ trade\(s\)/);
    } finally {
      warn.mockRestore();
    }
    expect(await db.trade.count({ where: { status: "OPEN" } })).toBe(120);
    expect(await reconcile(db, demo)).toEqual([]);
  });
});
