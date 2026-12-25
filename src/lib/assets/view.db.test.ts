import { beforeEach, describe, expect, it } from "vitest";
import { loadAssetsView } from "@/lib/assets/view";
import { adminCredit } from "@/lib/ledger/admin";
import { openTrade } from "@/lib/trades/open";
import { closeTradeByUser } from "@/lib/trades/settle";
import { createWithdrawalCode } from "@/lib/transfers/codes";
import { requestWithdrawal } from "@/lib/transfers/request";
import { db, resetDb } from "@/test/db";
import { createFakeFeed } from "@/test/fake-feed";
import { createUser, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

let admin: string;
let userId: string;
let real: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  real = u.accountIds.REAL;
  await createWithdrawalCode(db, { actorId: admin, code: "WD-TEST" });
});

describe("loadAssetsView", () => {
  it("lists every enabled fiat and crypto asset, held ones first, and never stocks", async () => {
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "100", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "BTC", amount: "0.001", reason: "x" });
    await requestWithdrawal(db, { userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: "Account 12345678, Test Bank", amount: "30", code: "WD-TEST", idempotencyKey: "w" });
    const data = await loadAssetsView(db, userId, "REAL");
    expect(data.rows.map((r) => r.symbol).slice(0, 2)).toEqual(["USD", "BTC"]);
    expect(data.rows.map((r) => r.symbol).sort()).toEqual(["BTC", "ETH", "USD", "USDC", "USDT"]);
    expect(data.rows[0]).toMatchObject({ symbol: "USD", kind: "FIAT", available: "70", locked: "30", total: "100", valueUsd: "100" });
    expect(data.rows[1]).toMatchObject({ symbol: "BTC", kind: "CRYPTO", total: "0.001", valueUsd: "45", priceUsd: "45000" });
    expect(data.rows.find((r) => r.symbol === "ETH")).toMatchObject({ total: "0", valueUsd: "0" });
    expect(data.totalUsd).toBe("145");
    expect(data).toMatchObject({ cryptoPct: 31, fiatPct: 69 });
  });

  it("shows user-visible activity newest first and leaves out holds", async () => {
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "100", reason: "x" });
    await requestWithdrawal(db, { userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: "Account 12345678, Test Bank", amount: "30", code: "WD-TEST", idempotencyKey: "w" });
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "BTC", amount: "0.001", reason: "x" });
    const { activity } = await loadAssetsView(db, userId, "REAL");
    expect(activity.map((a) => [a.label, a.symbol, a.amount, a.valueUsd])).toEqual([
      ["Balance credit", "BTC", "0.001", "45"],
      ["Balance credit", "USD", "100", "100"],
    ]);
  });

  it("shows a closed trade's payout and hides the trade's internal moves", async () => {
    await seedTestInstruments();
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "1000", reason: "x" });
    const feed = createFakeFeed();
    feed.prices.set("BTCUSDT", "50000");
    const now = new Date("2026-12-07T10:00:00Z");
    const { trade } = await openTrade(db, feed, { userId, mode: "REAL", symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "600", idempotencyKey: "v-1", now });
    feed.prices.set("BTCUSDT", "50500");
    await closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: new Date(now.getTime() + 10_000) });
    const { activity } = await loadAssetsView(db, userId, "REAL");
    expect(activity.map((a) => [a.label, a.amount])).toEqual([["Trade closed", "105"], ["Balance credit", "1000"]]);
  });

  it("keeps the demo and real accounts apart", async () => {
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "100", reason: "x" });
    const demo = await loadAssetsView(db, userId, "DEMO");
    expect(demo.totalUsd).toBe("0");
    expect(demo.activity).toEqual([]);
    expect(demo.rows.every((r) => r.total === "0")).toBe(true);
    expect(demo).toMatchObject({ cryptoPct: 0, fiatPct: 0 });
  });
});
