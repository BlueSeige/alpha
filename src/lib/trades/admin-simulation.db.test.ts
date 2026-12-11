import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reconcile } from "@/lib/ledger/reconcile";
import { closeTradeAtLivePrice, closeTradeAtPrice, closeTradeWithResult } from "@/lib/trades/admin";
import { openTrade, type OpenTradeInput } from "@/lib/trades/open";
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
  (await openTrade(db, feed, { userId, mode, symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "600", idempotencyKey: `s-${++n}`, now: at(0), ...extra })).trade;
const reload = (id: string) => db.trade.findUniqueOrThrow({ where: { id } });
const closeLegs = (id: string) => db.ledgerEntry.findMany({ where: { type: "TRADE_CLOSE", idempotencyKey: `trade:${id}:close` }, orderBy: { legIndex: "asc" } });
const atPrice = (tradeId: string, price: string, extra: { actorId?: string; reason?: string; now?: Date } = {}) =>
  closeTradeAtPrice(db, { actorId: extra.actorId ?? admin, tradeId, price, reason: extra.reason ?? "Class demo", now: extra.now ?? at(30) });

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
  await db.instrument.update({ where: { symbol: "BTC" }, data: { price: "50000", priceUpdatedAt: at(-3600) } });
});

afterEach(() => vi.unstubAllEnvs());

describe("with the switch off", () => {
  beforeEach(() => {
    // Opening needs a fresh price while the mode is off.
    return db.instrument.update({ where: { symbol: "BTC" }, data: { priceUpdatedAt: at(0) } });
  });

  it("off: close at an entered price works on any account", async () => {
    const trade = await openOn("DEMO");
    const before = await db.ledgerEntry.count();
    expect(await atPrice(trade.id, "50500")).toEqual({ reference: trade.reference, pnl: "5" });
    expect(await reload(trade.id)).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_PRICE", simulated: false, closedBy: admin, closedAt: at(30) });
    expect((await reload(trade.id)).exitPrice?.toFixed()).toBe("50500");
    expect(await db.ledgerEntry.count()).toBe(before + 2);
    expect(feed.candleCalls).toBe(0);
  });

  it("off: a result is accepted on any account", async () => {
    const realTrade = await openOn("REAL");
    const demoTrade = await openOn("DEMO");
    await closeTradeWithResult(db, { actorId: admin, tradeId: realTrade.id, pnl: "25", reason: "x", now: at(30) });
    await closeTradeWithResult(db, { actorId: admin, tradeId: demoTrade.id, pnl: "25", reason: "Demo session", now: at(30) });
    expect(await reload(realTrade.id)).toMatchObject({ closeReason: "ADMIN_RESULT", simulated: false, closedBy: admin });
    expect(await reload(demoTrade.id)).toMatchObject({ closeReason: "ADMIN_RESULT", simulated: false, closedBy: admin });
    const notes = await db.notification.findMany({ where: { userId } });
    expect(notes.map((note) => note.body).sort()).toEqual([
      `Trade ${demoTrade.reference} on your demo account was closed with a result of +25 USD.`,
      `Trade ${realTrade.reference} on your real account was closed with a result of +25 USD.`,
    ].sort());
    const audits = await db.auditLog.findMany({ where: { action: "trade.close_result" } });
    expect(audits.map((audit) => audit.meta)).toEqual(expect.arrayContaining([
      expect.objectContaining({ mode: "REAL", simulation: false }),
      expect.objectContaining({ mode: "DEMO", simulation: false }),
    ]));
  });
});

describe("in simulation", () => {
  beforeEach(() => vi.stubEnv("SIMULATION_MODE", "true"));

  it("on: a REAL result is accepted, labelled and audited", async () => {
    const trade = await openOn("REAL");
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "25", reason: "Class demo", now: at(30) });
    expect(await reload(trade.id)).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_RESULT", simulated: false, closedBy: admin, exitPrice: null });
    expect(await usd(real, "AVAILABLE")).toBe("1025");
    expect(await usd(real, "LOCKED")).toBe("0");
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.body).toBe(`Trade ${trade.reference} on your real account was closed with a result of +25 USD.`);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "trade.close_result" } });
    expect(audit.meta).toMatchObject({ reference: trade.reference, pnl: "25", reason: "Class demo", mode: "REAL", simulation: true });
    expect(await reconcile(db, real)).toEqual([]);
  });

  it("on: a DEMO result works as before", async () => {
    const trade = await openOn("DEMO");
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "-40", reason: "Class demo", now: at(30) });
    expect((await reload(trade.id)).pnl?.toFixed()).toBe("-40");
    expect(await usd(demo, "AVAILABLE")).toBe("960");
    expect((await db.notification.findFirstOrThrow({ where: { userId } })).body).toContain("on your demo account");
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "trade.close_result" } })).meta).toMatchObject({ mode: "DEMO", simulation: true });
  });

  it("on: closes at an entered price with P&L, notification and audit", async () => {
    const trade = await openOn("REAL", { takeProfit: "51000" });
    expect(await atPrice(trade.id, "52000")).toEqual({ reference: trade.reference, pnl: "20" }); // beyond the take-profit: used as given
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_PRICE", simulated: false, closedBy: admin, closedAt: at(30) });
    expect(closed.exitPrice?.toFixed()).toBe("52000");
    expect(closed.pnl?.toFixed()).toBe("20");
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } })).price?.toFixed()).toBe("50000"); // the market is untouched
    expect(await usd(real, "AVAILABLE")).toBe("1020");
    expect((await closeLegs(trade.id)).map((leg) => [leg.bucket, leg.amount.toFixed()])).toEqual([["LOCKED", "-100"], ["AVAILABLE", "120"]]);
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Your trade was closed with a result");
    expect(note.body).toBe(`Trade ${trade.reference} on your real account was closed at a price of 52000 USD. Result: +20 USD.`);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "trade.close_price" } });
    expect(audit).toMatchObject({ actorId: admin, targetId: trade.id, userId });
    expect(audit.meta).toEqual({ reference: trade.reference, exitPrice: "52000", pnl: "20", reason: "Class demo", mode: "REAL", simulation: true });
    expect(await reconcile(db, real)).toEqual([]);
    expect(feed.tickerCalls + feed.candleCalls).toBe(0);
  });

  it("a total loss at an entered price posts no payout", async () => {
    const trade = await openOn("DEMO");
    await atPrice(trade.id, "30000");
    expect((await reload(trade.id)).pnl?.toFixed()).toBe("-100");
    expect((await closeLegs(trade.id)).map((leg) => [leg.bucket, leg.amount.toFixed()])).toEqual([["LOCKED", "-100"]]);
    expect(await usd(demo, "AVAILABLE")).toBe("900");
    expect(await usd(demo, "LOCKED")).toBe("0");
  });

  it("refuses an entered price above the stake-times-leverage cap", async () => {
    const trade = await openOn("DEMO");
    await expect(atPrice(trade.id, "120000")).rejects.toThrow("A result cannot be more than the stake times the leverage (500 USD)");
    await expect(atPrice(trade.id, "abc")).rejects.toThrow("Enter a price greater than zero");
    await expect(atPrice(trade.id, "50500", { reason: " " })).rejects.toThrow("A reason is required");
    await expect(atPrice("nope", "50500")).rejects.toThrow("Unknown trade");
    expect((await reload(trade.id)).status).toBe("OPEN");
    expect(await atPrice(trade.id, "100000")).toMatchObject({ pnl: "500" }); // exactly the cap is allowed
  });

  it("closes an expired trade at an entered price", async () => {
    const trade = await openOn("DEMO", { durationSeconds: "120" });
    await atPrice(trade.id, "50250", { now: at(900) });
    expect(await reload(trade.id)).toMatchObject({ closeReason: "ADMIN_PRICE", closedAt: at(900) });
  });

  it("two admins closing at a price settle once", async () => {
    const trade = await openOn("DEMO");
    const results = await Promise.allSettled([atPrice(trade.id, "50500"), atPrice(trade.id, "51000", { actorId: admin2 })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected");
    expect(lost && lost.status === "rejected" && String(lost.reason)).toContain("This trade is already closed");
    expect((await closeLegs(trade.id)).length).toBe(2);
    expect(await db.auditLog.count({ where: { action: "trade.close_price" } })).toBe(1);
    expect(await db.notification.count()).toBe(1);
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("on: close at live price uses the admin price and says so", async () => {
    const trade = await openOn("REAL");
    await db.instrument.update({ where: { symbol: "BTC" }, data: { price: "50500", priceUpdatedAt: at(-60) } });
    await closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: trade.id, now: at(60) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ closeReason: "ADMIN_LIVE", simulated: false, closedBy: admin });
    expect(closed.exitPrice?.toFixed()).toBe("50500");
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.body).toBe(`Your trade ${trade.reference} was closed at the current price of 50500 USD. Result: +5 USD.`);
    expect(feed.tickerCalls + feed.candleCalls).toBe(0);
  });
});
