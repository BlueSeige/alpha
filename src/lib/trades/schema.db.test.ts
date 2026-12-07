import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let userId: string;
let accountId: string;
let instrumentId: string;
let n = 0;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  const u = await createUser();
  userId = u.user.id;
  accountId = u.accountIds.DEMO;
  const btc = await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } });
  instrumentId = (
    await db.instrument.create({ data: { symbol: "BTC", name: "Bitcoin", category: "CRYPTO", assetId: btc.id, feedSymbol: "BTCUSDT", tradable: true } })
  ).id;
});

const openedAt = new Date("2026-12-07T10:00:00.000Z");
const make = (extra: Record<string, unknown> = {}) => {
  n += 1;
  return db.trade.create({
    data: {
      reference: `TRD-${n}`, userId, accountId, instrumentId, direction: "BUY", stake: "100", leverage: 5, durationSeconds: 120,
      entryPrice: "50000", openedAt, expiresAt: new Date(openedAt.getTime() + 120_000), idempotencyKey: `k-${n}`, ...extra,
    } as never,
  });
};
const closed = { status: "CLOSED", closeReason: "USER", exitPrice: "50100", pnl: "1", closedAt: new Date() };

describe("Trade constraints", () => {
  it("starts open and not simulated", async () => {
    expect(await make()).toMatchObject({ status: "OPEN", simulated: false, closeReason: null });
  });

  it("refuses a zero stake, leverage outside 1 to 100, and a duration that is not allowed", async () => {
    await expect(make({ stake: "0" })).rejects.toThrow();
    await expect(make({ leverage: 0 })).rejects.toThrow();
    await expect(make({ leverage: 101 })).rejects.toThrow();
    await expect(make({ durationSeconds: 61 })).rejects.toThrow();
    await make({ leverage: 100, durationSeconds: 86400, expiresAt: new Date(openedAt.getTime() + 86_400_000) });
  });

  it("refuses a closed trade without reason, time or P&L, and an open trade with them", async () => {
    await expect(make({ status: "CLOSED" })).rejects.toThrow();
    await expect(make({ pnl: "1" })).rejects.toThrow();
    await make(closed);
  });

  it("refuses a loss larger than the stake", async () => {
    await expect(make({ ...closed, pnl: "-100.0001" })).rejects.toThrow();
    await make({ ...closed, pnl: "-100" });
  });

  it("marks simulated exactly the admin-result closes, which need an actor and no exit price", async () => {
    const result = { status: "CLOSED", closeReason: "ADMIN_RESULT", pnl: "5", closedAt: new Date(), closedBy: "admin" };
    await expect(make(result)).rejects.toThrow(); // simulated missing
    await expect(make({ ...closed, simulated: true })).rejects.toThrow();
    await expect(make({ ...result, simulated: true, closedBy: null })).rejects.toThrow();
    await make({ ...result, simulated: true });
    await expect(make({ ...closed, exitPrice: null })).rejects.toThrow();
  });

  it("moves from OPEN to CLOSED once and is never changed or deleted after", async () => {
    const t = await make();
    await db.trade.update({ where: { id: t.id }, data: { status: "CLOSED", closeReason: "USER", exitPrice: "50100", pnl: "1", closedAt: new Date() } });
    await expect(db.trade.update({ where: { id: t.id }, data: { pnl: "2" } })).rejects.toThrow();
    await expect(db.trade.delete({ where: { id: t.id } })).rejects.toThrow();
  });

  it("refuses a repeated idempotency key or reference", async () => {
    await make({ reference: "TRD-SAME", idempotencyKey: "a" });
    await expect(make({ reference: "TRD-SAME", idempotencyKey: "b" })).rejects.toThrow();
    await expect(make({ reference: "TRD-OTHER", idempotencyKey: "a" })).rejects.toThrow();
  });
});

describe("Instrument, Watchlist and Swap", () => {
  it("has unique symbols and positive prices", async () => {
    await expect(db.instrument.create({ data: { symbol: "BTC", name: "x", category: "CRYPTO" } })).rejects.toThrow();
    await expect(db.instrument.create({ data: { symbol: "ETH", name: "x", category: "CRYPTO", price: "0" } })).rejects.toThrow();
  });

  it("stars an instrument once per user", async () => {
    await db.watchlist.create({ data: { userId, instrumentId } });
    await expect(db.watchlist.create({ data: { userId, instrumentId } })).rejects.toThrow();
  });

  it("refuses a swap between one asset, or with a non-positive amount, and never changes a swap", async () => {
    const usd = await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } });
    const btc = await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } });
    const base = { userId, accountId, fromAssetId: usd.id, toAssetId: btc.id, fromAmount: "100", toAmount: "0.002", fromPriceUsd: "1", toPriceUsd: "50000" };
    await expect(db.swap.create({ data: { ...base, toAssetId: usd.id, idempotencyKey: "s1" } })).rejects.toThrow();
    await expect(db.swap.create({ data: { ...base, toAmount: "0", idempotencyKey: "s2" } })).rejects.toThrow();
    const swap = await db.swap.create({ data: { ...base, idempotencyKey: "s3" } });
    await expect(db.swap.update({ where: { id: swap.id }, data: { toAmount: "1" } })).rejects.toThrow();
  });

  it("accepts the new ledger entry types", async () => {
    const usd = await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } });
    for (const type of ["TRADE_OPEN", "TRADE_CLOSE", "SWAP"] as const) {
      await db.ledgerEntry.create({ data: { accountId, assetId: usd.id, bucket: "AVAILABLE", amount: "1", usdPrice: "1", type, groupId: `g-${type}` } });
    }
    expect(await db.ledgerEntry.count()).toBe(3);
  });
});
