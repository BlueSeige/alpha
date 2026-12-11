import { beforeEach, describe, expect, it } from "vitest";
import { restrictUser } from "@/lib/admin/restrictions";
import { InsufficientFundsError, ValidationError } from "@/lib/ledger/errors";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { openTrade, type OpenTradeInput } from "@/lib/trades/open";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = new Date("2026-12-07T10:00:00Z");
let feed: FakeFeed;
let admin: string;
let userId: string;
let demo: string;
let real: string;
let n = 0;

const usd = async (accountId: string, bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId, bucket, asset: { symbol: "USD" } } }))?.amount.toFixed() ?? "0";
const open = (extra: Partial<OpenTradeInput> = {}) =>
  openTrade(db, feed, {
    userId, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "120",
    idempotencyKey: `open-${++n}`, now: T0, ...extra,
  });
const nothingWritten = async () => {
  expect(await db.trade.count()).toBe(0);
  expect(await usd(demo, "AVAILABLE")).toBe("1000");
  expect(await usd(demo, "LOCKED")).toBe("0");
};

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  real = u.accountIds.REAL;
  await fund(demo, "USD", "1000");
  await fund(real, "USD", "500");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000");
  feed.prices.set("EURUSDT", "1.08");
});

describe("openTrade", () => {
  it("locks exactly the stake and records the trade at the server's price", async () => {
    const { trade, replayed } = await open();
    expect(replayed).toBe(false);
    expect(trade).toMatchObject({ userId, accountId: demo, direction: "BUY", leverage: 5, durationSeconds: 120, status: "OPEN" });
    expect(trade.reference).toMatch(/^TRD-[A-HJ-NP-Z2-9]{8}$/);
    expect(trade.stake.toFixed()).toBe("100");
    expect(trade.entryPrice.toFixed()).toBe("50000");
    expect(trade.openedAt).toEqual(T0);
    expect(trade.expiresAt).toEqual(new Date(T0.getTime() + 120_000));
    expect(await usd(demo, "AVAILABLE")).toBe("900");
    expect(await usd(demo, "LOCKED")).toBe("100");
    const legs = await db.ledgerEntry.findMany({ where: { type: "TRADE_OPEN" }, orderBy: { legIndex: "asc" } });
    expect(legs.map((leg) => [leg.bucket, leg.amount.toFixed(), leg.idempotencyKey, leg.reference])).toEqual([
      ["AVAILABLE", "-100", `trade:${trade.id}:open`, trade.reference],
      ["LOCKED", "100", `trade:${trade.id}:open`, trade.reference],
    ]);
  });

  it("uses the real account in real mode", async () => {
    const { trade } = await open({ mode: "REAL", symbol: "EURUSD", direction: "SELL", stake: "50" });
    expect(trade.accountId).toBe(real);
    expect(await usd(real, "LOCKED")).toBe("50");
    expect(await usd(demo, "LOCKED")).toBe("0");
  });

  it("refuses more than the available balance, less than $1 and too many decimals, and locks nothing", async () => {
    await expect(open({ stake: "1000.0001" })).rejects.toThrow(InsufficientFundsError);
    await expect(open({ stake: "0.99" })).rejects.toThrow("The minimum stake is $1.00");
    await expect(open({ stake: "1.00001" })).rejects.toThrow("Amount has too many decimal places (maximum 4)");
    await expect(open({ stake: "-5" })).rejects.toThrow(ValidationError);
    await nothingWritten();
  });

  it("refuses a user whose trading is locked, and a suspended user", async () => {
    await restrictUser(db, { actorId: admin, userId, kind: "TRADING_LOCKED", reason: "risk review" });
    await expect(open()).rejects.toThrow("Trading is locked: risk review");
    await nothingWritten();
    const other = await createUser();
    await restrictUser(db, { actorId: admin, userId: other.user.id, kind: "SUSPENDED", reason: "fraud check" });
    await expect(openTrade(db, feed, {
      userId: other.user.id, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "1", leverage: "1", durationSeconds: "120", idempotencyKey: "s-1", now: T0,
    })).rejects.toThrow("Your account is suspended: fraud check");
  });

  it("refuses tampered leverage, duration and direction, and writes nothing", async () => {
    for (const leverage of ["101", "0", "5.5", "-1", "abc"]) await expect(open({ leverage }), leverage).rejects.toThrow("Leverage must be a whole number from 1 to 100");
    for (const durationSeconds of ["61", "0", "7200"]) await expect(open({ durationSeconds }), durationSeconds).rejects.toThrow("Choose a duration");
    await expect(open({ direction: "HOLD" })).rejects.toThrow("Choose Buy or Sell");
    await nothingWritten();
    const { trade } = await open({ symbol: "AAPL" }); // a stock trades at the house price
    expect(trade.entryPrice.toFixed()).toBe("343.98145");
  });

  it("checks the take-profit and stop-loss against the server's entry price", async () => {
    await expect(open({ takeProfit: "49000" })).rejects.toThrow("For a Buy the take-profit must be above the entry price");
    await expect(open({ direction: "SELL", stopLoss: "49000" })).rejects.toThrow("For a Sell the stop-loss must be above the entry price");
    await nothingWritten();
    const { trade } = await open({ takeProfit: "51000", stopLoss: "49000" });
    expect(trade.takeProfit?.toFixed()).toBe("51000");
    expect(trade.stopLoss?.toFixed()).toBe("49000");
  });

  it("refuses a stale or missing price and locks nothing", async () => {
    await expect(open({ symbol: "XAU" })).rejects.toThrow(PriceUnavailableError); // the feed does not list PAXGUSDT
    await db.instrument.update({ where: { symbol: "BTC" }, data: { price: "50000", priceUpdatedAt: new Date(T0.getTime() - 16_000) } });
    feed.failTickers = true;
    await expect(open()).rejects.toThrow("Price unavailable, try again in a moment");
    await nothingWritten();
  });

  it("replays a repeated key without locking twice, and refuses another user's key", async () => {
    const first = await open({ idempotencyKey: "same" });
    const again = await open({ idempotencyKey: "same" });
    expect(again).toMatchObject({ replayed: true });
    expect(again.trade.id).toBe(first.trade.id);
    expect(await db.trade.count()).toBe(1);
    expect(await usd(demo, "LOCKED")).toBe("100");
    const stranger = await createUser();
    await expect(openTrade(db, feed, {
      userId: stranger.user.id, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "1", leverage: "1", durationSeconds: "120", idempotencyKey: "same", now: T0,
    })).rejects.toThrow("This request key was already used for a different request");
  });

  it("allows at most 20 open trades, even when two are opened at the same time", async () => {
    for (let i = 0; i < 19; i++) await open({ stake: "10" });
    const results = await Promise.allSettled([open({ stake: "10" }), open({ stake: "10" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(refused.reason)).toContain("You can have at most 20 open trades");
    expect(await db.trade.count({ where: { status: "OPEN" } })).toBe(20);
    expect(await usd(demo, "LOCKED")).toBe("200");
  });
});
