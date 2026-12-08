import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openPosition } from "@/lib/earn/open";
import { settleMatured } from "@/lib/earn/settle";
import { loadAccountSummary } from "@/lib/summary";
import { closeTradeWithResult } from "@/lib/trades/admin";
import { openTrade } from "@/lib/trades/open";
import { db, resetDb } from "@/test/db";
import { createFakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const DAY = 86_400_000;
let admin: string;
let userId: string;
let real: string;
let demo: string;
let n = 0;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  real = u.accountIds.REAL;
  demo = u.accountIds.DEMO;
  await fund(real, "USD", "1000");
  await fund(demo, "USD", "1000");
});
afterEach(() => vi.unstubAllEnvs());

describe("loadAccountSummary", () => {
  it("is all zeros for a new user", async () => {
    expect(await loadAccountSummary(db, userId)).toEqual({ totalDeposits: 0, totalWithdrawals: 0, totalProfits: 0, totalTrades: 0 });
  });

  it("counts every REAL trade and sums the closed REAL P&L, ignoring demo trades", async () => {
    const feed = createFakeFeed();
    feed.prices.set("BTCUSDT", "50000");
    const now = new Date();
    const open = (mode: "REAL" | "DEMO") =>
      openTrade(db, feed, { userId, mode, symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "120", idempotencyKey: `s-${++n}`, now });
    const a = (await open("REAL")).trade;
    const b = (await open("REAL")).trade;
    await open("REAL"); // stays open: counted, no profit yet
    const d = (await open("DEMO")).trade;
    vi.stubEnv("SIMULATION_MODE", "true");
    await closeTradeWithResult(db, { actorId: admin, tradeId: a.id, pnl: "30", reason: "x", now });
    await closeTradeWithResult(db, { actorId: admin, tradeId: b.id, pnl: "-10", reason: "x", now });
    await closeTradeWithResult(db, { actorId: admin, tradeId: d.id, pnl: "500", reason: "x", now });
    expect(await loadAccountSummary(db, userId)).toMatchObject({ totalTrades: 3, totalProfits: 20 });
  });

  it("adds the returns of closed REAL earn positions at the asset's price, and not demo ones or active ones", async () => {
    vi.stubEnv("SIMULATION_MODE", "true");
    const eth = (await db.asset.findUniqueOrThrow({ where: { symbol: "ETH" } })).id;
    const pool = await db.earnProduct.create({ data: { kind: "STAKE", name: "P", assetId: eth, roiPct: "10", termDays: 10, minAmount: "1" } });
    await fund(real, "ETH", "10");
    await fund(demo, "ETH", "10");
    const t0 = new Date(Date.now() - 20 * DAY);
    const open = (mode: "REAL" | "DEMO", amount: string) => openPosition(db, { userId, mode, productId: pool.id, amount, idempotencyKey: `e-${++n}`, now: t0 });
    await open("REAL", "2"); // return 0.2 ETH x 1500 = 300 USD
    await open("DEMO", "5");
    await settleMatured(db, { now: new Date() });
    await openPosition(db, { userId, mode: "REAL", productId: pool.id, amount: "1", idempotencyKey: `e-${++n}`, now: new Date() }); // still active
    expect((await loadAccountSummary(db, userId)).totalProfits).toBe(300);
  });
});
