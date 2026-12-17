import { beforeEach, describe, expect, it } from "vitest";
import { NotAdminError, NotFoundError } from "@/lib/ledger/errors";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { refreshQuotes } from "@/lib/markets/prices";
import { addTradeProfit, closeTradeAtLivePrice, closeTradeWithResult, fixTrade, listTradeQueue, openTradeCount } from "@/lib/trades/admin";
import { openTrade, type OpenTradeInput } from "@/lib/trades/open";
import { closeTradeByUser } from "@/lib/trades/settle";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1000);
let feed: FakeFeed;
let admin: string;
let admin2: string;
let userId: string;
let demo: string;
let real: string;
let n = 0;

const usd = async (accountId: string, bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId, bucket, asset: { symbol: "USD" } } }))?.amount.toFixed() ?? "0";
const openOn = async (mode: "DEMO" | "REAL", extra: Partial<OpenTradeInput> = {}) =>
  (await openTrade(db, feed, { userId, mode, symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "600", idempotencyKey: `a-${++n}`, now: at(0), ...extra })).trade;
const reload = (id: string) => db.trade.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  admin = (await createUser("ADMIN")).user.id;
  admin2 = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  real = u.accountIds.REAL;
  await fund(demo, "USD", "1000");
  await fund(real, "USD", "1000");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000");
});

describe("closeTradeAtLivePrice", () => {
  it("closes any account's trade at the live price, with audit and notification in the same change", async () => {
    const trade = await openOn("REAL");
    feed.prices.set("BTCUSDT", "50500");
    expect(await closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: trade.id, now: at(60) })).toEqual({ reference: trade.reference });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_LIVE", closedBy: admin, simulated: false });
    expect(closed.pnl?.toFixed()).toBe("5");
    expect(await usd(real, "AVAILABLE")).toBe("1005");
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Your trade was closed");
    expect(note.body).toContain(trade.reference);
    expect(note.body).toContain("+5 USD");
    expect(note.body).not.toContain("expiry price was unavailable");
    expect(await db.auditLog.count({ where: { action: "trade.close_live", targetId: trade.id, actorId: admin } })).toBe(1);
    const leg = await db.ledgerEntry.findFirstOrThrow({ where: { type: "TRADE_CLOSE", bucket: "LOCKED" } });
    expect(leg.actorId).toBe(admin);
  });

  it("settles once when two admins, or an admin and the owner, close at the same time", async () => {
    const first = await openOn("DEMO");
    const second = await openOn("DEMO");
    const pair = await Promise.allSettled([
      closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: first.id, now: at(60) }),
      closeTradeAtLivePrice(db, feed, { actorId: admin2, tradeId: first.id, now: at(60) }),
    ]);
    expect(pair.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(String((pair.find((r) => r.status === "rejected") as PromiseRejectedResult).reason)).toContain("This trade is already closed");
    expect(await db.auditLog.count({ where: { action: "trade.close_live" } })).toBe(1);
    expect(await db.notification.count()).toBe(1);

    const mixed = await Promise.allSettled([
      closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: second.id, now: at(61) }),
      closeTradeByUser(db, feed, { userId, tradeId: second.id, now: at(61) }),
    ]);
    expect(mixed.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.ledgerEntry.count({ where: { type: "TRADE_CLOSE", reference: second.reference } })).toBe(2);
    expect(await usd(demo, "AVAILABLE")).toBe("1000");
    expect(await usd(demo, "LOCKED")).toBe("0");
  });
});

describe("closeTradeWithResult", () => {
  it("closes a REAL trade with the entered result, with audit and notification", async () => {
    const trade = await openOn("REAL");
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "25", reason: "Live session", now: at(30) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_RESULT", simulated: false, closedBy: admin, exitPrice: null });
    expect(closed.pnl?.toFixed()).toBe("25");
    expect(await usd(real, "AVAILABLE")).toBe("1025");
    expect(await usd(real, "LOCKED")).toBe("0");
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Your trade closed with a result");
    expect(note.body).toContain("was closed with a result of +25 USD");
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "trade.close_result" } });
    expect(audit).toMatchObject({ actorId: admin, targetId: trade.id, userId });
    expect(audit.meta).toMatchObject({ reference: trade.reference, pnl: "25", reason: "Live session", mode: "REAL" });
  });

  it("closes a DEMO trade with the entered result, with audit and notification", async () => {
    const trade = await openOn("DEMO");
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "25", reason: "Demo session", now: at(30) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_RESULT", simulated: false, closedBy: admin, exitPrice: null });
    expect(closed.pnl?.toFixed()).toBe("25");
    expect(await usd(demo, "AVAILABLE")).toBe("1025");
    expect(await usd(demo, "LOCKED")).toBe("0");
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Your trade closed with a result");
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "trade.close_result" } });
    expect(audit).toMatchObject({ actorId: admin, targetId: trade.id, userId });
    expect(audit.meta).toMatchObject({ reference: trade.reference, pnl: "25", reason: "Demo session", mode: "DEMO" });
  });

  it("accepts a loss of the whole stake but not more, and needs a reason", async () => {
    const trade = await openOn("DEMO");
    await expect(closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "-100.01", reason: "x" })).rejects.toThrow("A loss cannot be more than the stake (100 USD)");
    await expect(closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "-10", reason: "  " })).rejects.toThrow("A reason is required");
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "-100", reason: "x" });
    expect(await usd(demo, "AVAILABLE")).toBe("900");
    expect(await usd(demo, "LOCKED")).toBe("0");
    await expect(closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "1", reason: "x" })).rejects.toThrow("This trade is already closed");
  });

  it("caps the result at stake times leverage and at four decimals", async () => {
    const trade = await openOn("DEMO");
    await expect(closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "500.0001", reason: "x" })).rejects.toThrow("A result cannot be more than the stake times the leverage (500 USD)");
    await expect(closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "1.00001", reason: "x" })).rejects.toThrow("too many decimal places");
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "500", reason: "x" });
    expect(await usd(demo, "AVAILABLE")).toBe("1500");
    expect(await usd(demo, "LOCKED")).toBe("0");
  });
});

describe("an expired trade whose expiry price can never be found", () => {
  // T0 + 600 s is the expiry; nothing is published in the candle history, so the system close is permanently "unavailable".
  it("can be closed by an admin at the live price, which the audit and the notification say", async () => {
    const trade = await openOn("REAL");
    feed.prices.set("BTCUSDT", "50500");
    await closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: trade.id, now: at(700) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_LIVE", closedBy: admin, simulated: false });
    expect(closed.exitPrice?.toFixed()).toBe("50500");
    expect(closed.pnl?.toFixed()).toBe("5");
    expect(await usd(real, "LOCKED")).toBe("0");
    expect(await usd(real, "AVAILABLE")).toBe("1005");
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.body).toContain("at the live price of 50500 USD because the expiry price was unavailable. Result: +5 USD.");
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "trade.close_live", targetId: trade.id } });
    expect(audit.meta).toMatchObject({ expiryPriceUnavailable: "permanent", reason: expect.stringContaining("expiry price was unavailable") });
  });

  it("is closed immediately when the history was read and holds nothing recent enough (permanent), with or without a take-profit", async () => {
    const plain = await openOn("REAL");
    const targeted = await openOn("REAL", { takeProfit: "90000", stopLoss: "10000" });
    feed.prices.set("BTCUSDT", "50500");
    await closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: plain.id, now: at(700) });
    await closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: targeted.id, now: at(700) });
    const audits = await db.auditLog.findMany({ where: { action: "trade.close_live" } });
    expect(audits).toHaveLength(2);
    for (const audit of audits) expect(audit.meta).toMatchObject({ expiryPriceUnavailable: "permanent" });
  });

  it("is NOT closed at the live price during a candle outage less than 24 hours after expiry, with or without a take-profit", async () => {
    const plain = await openOn("REAL");
    const targeted = await openOn("REAL", { takeProfit: "90000", stopLoss: "10000" });
    feed.failCandles = true;
    feed.prices.set("BTCUSDT", "50500");
    for (const trade of [plain, targeted]) {
      for (const seconds of [700, 600 + 3600, 600 + 24 * 3600 - 1]) {
        await expect(closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: trade.id, now: at(seconds) })).rejects.toThrow(PriceUnavailableError);
      }
      expect((await reload(trade.id)).status).toBe("OPEN");
    }
    expect(await usd(real, "LOCKED")).toBe("200");
    expect(await db.auditLog.count()).toBe(0);
    expect(await db.notification.count()).toBe(0);
    expect(await db.ledgerEntry.count({ where: { type: "TRADE_CLOSE" } })).toBe(0);
  });

  it("is closed at the live price when the candle outage has lasted 24 hours, and the audit and notification say so", async () => {
    const trade = await openOn("REAL");
    feed.failCandles = true;
    feed.prices.set("BTCUSDT", "50500");
    await closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: trade.id, now: at(600 + 25 * 3600) });
    expect(await reload(trade.id)).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_LIVE", closedBy: admin });
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "trade.close_live", targetId: trade.id } });
    expect(audit.meta).toMatchObject({ expiryPriceUnavailable: "feed-outage-after-24h", reason: expect.stringContaining("more than 24 hours") });
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.body).toContain("at the live price of 50500 USD because the expiry price could not be read for more than 24 hours. Result: +5 USD.");
    expect(await usd(real, "LOCKED")).toBe("0");
  });

  it("still refuses the owner, and a stale live price, and leaves the stake locked", async () => {
    const trade = await openOn("REAL");
    await expect(closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(700) })).rejects.toThrow(PriceUnavailableError);
    feed.failTickers = true;
    await expect(closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: trade.id, now: at(700) })).rejects.toThrow(PriceUnavailableError);
    expect((await reload(trade.id)).status).toBe("OPEN");
    expect(await usd(real, "LOCKED")).toBe("100");
    expect(await db.auditLog.count()).toBe(0);
    expect(await db.notification.count()).toBe(0);
  });

  it("is not closed at the live price while the system close is only waiting for the expiry candle", async () => {
    const trade = await openOn("REAL");
    await expect(closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: trade.id, now: at(602) })).rejects.toThrow("being settled");
    expect((await reload(trade.id)).status).toBe("OPEN");
  });

  it("is not closed at the live price before expiry when only the candle history is down", async () => {
    const trade = await openOn("REAL", { takeProfit: "90000" });
    feed.failCandles = true;
    await expect(closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: trade.id, now: at(60) })).rejects.toThrow(PriceUnavailableError);
    expect((await reload(trade.id)).status).toBe("OPEN");
  });

  it("lets a take-profit touch that can be resolved take precedence over the live price", async () => {
    const trade = await openOn("REAL", { takeProfit: "50500" });
    feed.candle("BTCUSDT", "1m", T0, "50000", "50600", "49900", "50550");
    feed.prices.set("BTCUSDT", "40000");
    await expect(closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: trade.id, now: at(700) })).rejects.toThrow("This trade had already closed (Take profit)");
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ closeReason: "TAKE_PROFIT", closedBy: null });
    expect(closed.exitPrice?.toFixed()).toBe("50500");
    expect(await db.auditLog.count()).toBe(0);
  });

  it("can be closed with a result on any account when its instrument has no feed", async () => {
    const real1 = await openOn("REAL");
    const demo1 = await openOn("DEMO");
    await db.instrument.update({ where: { symbol: "BTC" }, data: { feedSymbol: null } });
    await expect(closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: real1.id, now: at(700) })).rejects.toThrow(PriceUnavailableError);
    expect((await reload(real1.id)).status).toBe("OPEN");
    await closeTradeWithResult(db, { actorId: admin, tradeId: real1.id, pnl: "5", reason: "x", now: at(700) });
    await closeTradeWithResult(db, { actorId: admin, tradeId: demo1.id, pnl: "-20", reason: "Stuck trade", now: at(700) });
    expect(await reload(real1.id)).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_RESULT", simulated: false });
    expect(await reload(demo1.id)).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_RESULT", simulated: false });
    expect(await usd(real, "AVAILABLE")).toBe("1005");
    expect(await usd(real, "LOCKED")).toBe("0");
    expect(await usd(demo, "AVAILABLE")).toBe("980");
    expect(await usd(demo, "LOCKED")).toBe("0");
  });

  it("can have a result set on a trade whose live price is unavailable", async () => {
    const trade = await openOn("DEMO");
    feed.failTickers = true;
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "30", reason: "Stuck trade", now: at(700) });
    expect(await usd(demo, "AVAILABLE")).toBe("1030");
    expect(await usd(demo, "LOCKED")).toBe("0");
  });
});

describe("addTradeProfit", () => {
  it("adds a profit to an open trade without closing it, and the next close pays it on top", async () => {
    const trade = await openOn("REAL");
    expect(await addTradeProfit(db, { actorId: admin, tradeId: trade.id, amount: "15", reason: "Good session", now: at(30) })).toEqual({ reference: trade.reference, profit: "15" });
    const kept = await reload(trade.id);
    expect(kept.status).toBe("OPEN");
    expect(kept.bonusPnl.toFixed()).toBe("15");
    expect(await usd(real, "LOCKED")).toBe("100");
    expect(await usd(real, "AVAILABLE")).toBe("900");
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Your trade received a profit");
    expect(note.body).toBe(`Trade ${trade.reference} on your real account received a profit of +15 USD. It keeps running.`);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "trade.add_profit", targetId: trade.id } });
    expect(audit).toMatchObject({ actorId: admin, userId });
    expect(audit.meta).toMatchObject({ reference: trade.reference, profit: "15", reason: "Good session", mode: "REAL", simulation: false });
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "25", reason: "Live session", now: at(60) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_RESULT" });
    expect(closed.pnl?.toFixed()).toBe("40");
    expect(await usd(real, "AVAILABLE")).toBe("1040");
    expect(await usd(real, "LOCKED")).toBe("0");
    await expect(addTradeProfit(db, { actorId: admin, tradeId: trade.id, amount: "5", reason: "x" })).rejects.toThrow("This trade is already closed");
  });

  it("validates the profit and stacks several additions", async () => {
    const trade = await openOn("DEMO");
    await expect(addTradeProfit(db, { actorId: admin, tradeId: trade.id, amount: "0", reason: "x" })).rejects.toThrow("The profit must be greater than zero");
    await expect(addTradeProfit(db, { actorId: admin, tradeId: trade.id, amount: "-5", reason: "x" })).rejects.toThrow("The profit must be greater than zero");
    await expect(addTradeProfit(db, { actorId: admin, tradeId: trade.id, amount: "500.0001", reason: "x" })).rejects.toThrow("A profit cannot be more than the stake times the leverage (500 USD)");
    await expect(addTradeProfit(db, { actorId: admin, tradeId: trade.id, amount: "1.00001", reason: "x" })).rejects.toThrow("too many decimal places");
    await expect(addTradeProfit(db, { actorId: admin, tradeId: trade.id, amount: "5", reason: "   " })).rejects.toThrow("A reason is required");
    await expect(addTradeProfit(db, { actorId: admin, tradeId: "nope", amount: "5", reason: "x" })).rejects.toThrow("Unknown trade");
    expect((await reload(trade.id)).status).toBe("OPEN");
    await addTradeProfit(db, { actorId: admin, tradeId: trade.id, amount: "5", reason: "x" });
    await addTradeProfit(db, { actorId: admin2, tradeId: trade.id, amount: "10", reason: "y" });
    expect((await reload(trade.id)).bonusPnl.toFixed()).toBe("15");
    feed.prices.set("BTCUSDT", "51000");
    await refreshQuotes(db, feed, at(10));
    const queue = await listTradeQueue(db, admin, at(10));
    expect(queue.open.map((row) => [row.reference, row.livePnl])).toEqual([[trade.reference, "25"]]);
  });
});

describe("the queue", () => {
  it("lists open trades first with live P&L, then closed ones, and counts the open ones", async () => {
    const open = await openOn("DEMO");
    const done = await openOn("REAL");
    await closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: done.id, now: at(1) });
    feed.prices.set("BTCUSDT", "51000");
    await refreshQuotes(db, feed, at(10));
    const queue = await listTradeQueue(db, admin, at(10));
    expect(queue.open.map((row) => [row.reference, row.mode, row.symbol, row.livePnl])).toEqual([[open.reference, "DEMO", "BTC", "10"]]);
    expect(queue.closed.map((row) => [row.reference, row.mode, row.closeReason])).toEqual([[done.reference, "REAL", "ADMIN_LIVE"]]);
    expect(queue.open[0]).toMatchObject({ userId, userEmail: expect.stringContaining("@example.com"), stake: "100", leverage: 5 });
    expect(await openTradeCount(db, admin)).toBe(1);
  });

  it("is admin only", async () => {
    await expect(listTradeQueue(db, userId)).rejects.toThrow(NotAdminError);
    await expect(openTradeCount(db, userId)).rejects.toThrow(NotAdminError);
  });
});

describe("fixTrade", () => {
  it("an open trade keeps running and takes the entered result as its bonus, with a notification", async () => {
    const trade = await openOn("REAL");
    const { reference, pnl } = await fixTrade(db, { actorId: admin, tradeId: trade.id, pnl: "30", reason: "typo in the result" });
    expect(reference).toBe(trade.reference);
    expect(pnl).toBe("30");
    const kept = await reload(trade.id);
    expect(kept.status).toBe("OPEN");
    expect(kept.bonusPnl?.toFixed()).toBe("30");
    const note = await db.notification.findFirstOrThrow({ where: { userId, title: "Your trade was updated" } });
    expect(note.body).toContain("+30 USD");
    expect(note.body).toContain("keeps running");
    expect(await db.auditLog.count({ where: { action: "trade.fix", targetId: trade.id, actorId: admin } })).toBe(1);
    expect(await usd(real, "AVAILABLE")).toBe("900");
  });

  it("a closed trade moves the account by the difference between the old and the corrected result", async () => {
    const trade = await openOn("REAL");
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "25", reason: "closed by hand" });
    expect(await usd(real, "AVAILABLE")).toBe("1025");
    const { pnl } = await fixTrade(db, { actorId: admin, tradeId: trade.id, pnl: "40", reason: "correction" });
    expect(pnl).toBe("40");
    const corrected = await reload(trade.id);
    expect(corrected.status).toBe("CLOSED");
    expect(corrected.pnl?.toFixed()).toBe("25");
    expect(await usd(real, "AVAILABLE")).toBe("1040");
    const note = await db.notification.findFirstOrThrow({ where: { userId, title: "Your trade result was corrected" } });
    expect(note.body).toContain(trade.reference);
    expect(note.body).toContain("+40 USD");
    const entry = await db.ledgerEntry.findFirstOrThrow({ where: { type: "ADMIN_ADJUSTMENT", accountId: real, reason: "correction" } });
    expect(entry.amount.toFixed()).toBe("15");
  });

  it("a correction back to the same result posts nothing, and bad input is refused", async () => {
    const trade = await openOn("DEMO");
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "25", reason: "done" });
    const before = await usd(demo, "AVAILABLE");
    await fixTrade(db, { actorId: admin, tradeId: trade.id, pnl: "25", reason: "same" });
    expect(await usd(demo, "AVAILABLE")).toBe(before);
    await expect(fixTrade(db, { actorId: admin, tradeId: "nope", pnl: "10", reason: "x" })).rejects.toThrow(NotFoundError);
    await expect(fixTrade(db, { actorId: userId, tradeId: trade.id, pnl: "10", reason: "x" })).rejects.toThrow(NotAdminError);
    await expect(fixTrade(db, { actorId: admin, tradeId: trade.id, pnl: "99999", reason: "x" })).rejects.toThrow();
    expect(await db.auditLog.count({ where: { action: "trade.fix", targetId: trade.id } })).toBe(1);
  });
});
