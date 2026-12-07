import { beforeEach, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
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

type TradeExtra = Partial<Prisma.TradeUncheckedCreateInput>;

const openedAt = new Date("2026-12-07T10:00:00.000Z");
const make = (extra: TradeExtra = {}) => {
  n += 1;
  return db.trade.create({
    data: {
      reference: `TRD-${n}`, userId, accountId, instrumentId, direction: "BUY", stake: "100", leverage: 5, durationSeconds: 120,
      entryPrice: "50000", openedAt, expiresAt: new Date(openedAt.getTime() + 120_000), idempotencyKey: `k-${n}`, ...extra,
    },
  });
};
const closed: TradeExtra = { status: "CLOSED", closeReason: "USER", exitPrice: "50100", pnl: "1", closedAt: new Date() };
const adminResult: TradeExtra = { status: "CLOSED", closeReason: "ADMIN_RESULT", pnl: "5", closedAt: new Date(), closedBy: "admin", simulated: true };
const adminPrice: TradeExtra = { status: "CLOSED", closeReason: "ADMIN_PRICE", exitPrice: "50100", pnl: "1", closedAt: new Date(), closedBy: "admin", simulated: true };

// Each row provokes exactly one CHECK constraint; the name is asserted so a different violation cannot pass for it.
const violations: [title: string, extra: TradeExtra, constraint: string][] = [
  ["a zero stake", { stake: "0" }, "Trade_stake_positive"],
  ["leverage 0", { leverage: 0 }, "Trade_leverage_range"],
  ["leverage 101", { leverage: 101 }, "Trade_leverage_range"],
  ["a duration that is not allowed", { durationSeconds: 61 }, "Trade_duration_allowed"],
  ["a zero entry price", { entryPrice: "0" }, "Trade_entry_positive"],
  ["a zero take profit", { takeProfit: "0" }, "Trade_targets_positive"],
  ["a negative stop loss", { stopLoss: "-1" }, "Trade_targets_positive"],
  ["an expiry equal to the open time", { expiresAt: openedAt }, "Trade_expiry_after_open"],
  ["an expiry before the open time", { expiresAt: new Date(openedAt.getTime() - 1000) }, "Trade_expiry_after_open"],
  ["a closed status with nothing else", { status: "CLOSED" }, "Trade_close_consistent"],
  ["a closed trade without a close time", { ...closed, closedAt: null }, "Trade_close_consistent"],
  ["a closed trade without a close reason", { ...closed, closeReason: null }, "Trade_close_consistent"],
  ["a closed trade without P&L", { ...closed, pnl: null }, "Trade_close_consistent"],
  ["an open trade with P&L", { pnl: "1" }, "Trade_close_consistent"],
  ["an open trade with an exit price", { exitPrice: "50100" }, "Trade_close_consistent"],
  ["an open trade with a close time", { closedAt: new Date() }, "Trade_close_consistent"],
  ["a real close without an exit price", { ...closed, exitPrice: null }, "Trade_exit_price"],
  ["a real close with a zero exit price", { ...closed, exitPrice: "0" }, "Trade_exit_price"],
  ["a loss larger than the stake", { ...closed, pnl: "-100.0001" }, "Trade_loss_capped"],
  ["an admin result that is not marked simulated", { ...adminResult, simulated: false }, "Trade_simulated_only_admin_result"],
  ["a simulated trade that is not an admin result", { ...closed, simulated: true }, "Trade_simulated_only_admin_result"],
  ["an admin result without an actor", { ...adminResult, closedBy: null }, "Trade_admin_close_has_actor"],
  ["an admin live close without an actor", { ...closed, closeReason: "ADMIN_LIVE", closedBy: null }, "Trade_admin_close_has_actor"],
  ["an admin price close that is not marked simulated", { ...adminPrice, simulated: false }, "Trade_simulated_only_admin_result"],
  ["an admin live close marked simulated", { ...closed, closeReason: "ADMIN_LIVE", closedBy: "admin", simulated: true }, "Trade_simulated_only_admin_result"],
  ["an admin price close without an actor", { ...adminPrice, closedBy: null }, "Trade_admin_close_has_actor"],
  ["an admin price close without an exit price", { ...adminPrice, exitPrice: null }, "Trade_exit_price"],
];

describe("Trade constraints", () => {
  it("starts open and not simulated", async () => {
    expect(await make()).toMatchObject({ status: "OPEN", simulated: false, closeReason: null });
  });

  it.each(violations)("refuses %s (%s)", async (_title, extra, constraint) => {
    await expect(make(extra)).rejects.toThrow(new RegExp(`violates check constraint "${constraint}"`));
  });

  it("accepts the boundary values", async () => {
    await make({ leverage: 1 });
    await make({ leverage: 100, durationSeconds: 86400, expiresAt: new Date(openedAt.getTime() + 86_400_000) });
    await make({ ...closed, pnl: "-100" });
    await make({ takeProfit: "51000", stopLoss: "49000" });
  });

  it("accepts a real close, an admin live close with an actor, and an admin result with no exit price", async () => {
    await make(closed);
    await make({ ...closed, closeReason: "ADMIN_LIVE", closedBy: "admin" });
    expect(await make(adminResult)).toMatchObject({ simulated: true, exitPrice: null });
  });

  it("accepts an admin price close", async () => {
    expect(await make(adminPrice)).toMatchObject({ simulated: true, closeReason: "ADMIN_PRICE", closedBy: "admin" });
  });

  it("moves from OPEN to CLOSED once and is never changed after", async () => {
    const t = await make();
    await db.trade.update({ where: { id: t.id }, data: { status: "CLOSED", closeReason: "USER", exitPrice: "50100", pnl: "1", closedAt: new Date() } });
    await expect(db.trade.update({ where: { id: t.id }, data: { pnl: "2" } })).rejects.toThrow(/is closed and cannot change/);
    await expect(db.trade.update({ where: { id: t.id }, data: { status: "OPEN" } })).rejects.toThrow(/is closed and cannot change/);
  });

  it("is never deleted, open or closed", async () => {
    const open = await make();
    const done = await make(closed);
    await expect(db.trade.delete({ where: { id: open.id } })).rejects.toThrow(/DELETE on "Trade" is not allowed/);
    await expect(db.trade.delete({ where: { id: done.id } })).rejects.toThrow(/DELETE on "Trade" is not allowed/);
  });

  it("refuses a repeated idempotency key or reference", async () => {
    await make({ reference: "TRD-SAME", idempotencyKey: "a" });
    await expect(make({ reference: "TRD-SAME", idempotencyKey: "b" })).rejects.toThrow(/Trade_reference_key/);
    await expect(make({ reference: "TRD-OTHER", idempotencyKey: "a" })).rejects.toThrow(/Trade_idempotencyKey_key/);
  });
});

describe("InstrumentPriceChange", () => {
  const change = (extra: Partial<Prisma.InstrumentPriceChangeUncheckedCreateInput> = {}) =>
    db.instrumentPriceChange.create({ data: { instrumentId, oldPrice: "50000", newPrice: "51000", source: "ADMIN", actorId: "admin", reason: "demo", ...extra } });

  it("accepts a change, and a first price with no old one", async () => {
    await change();
    await change({ oldPrice: null });
    expect(await db.instrumentPriceChange.count()).toBe(2);
  });

  it.each([
    ["a zero new price", { newPrice: "0" }, "InstrumentPriceChange_new_positive"],
    ["a negative old price", { oldPrice: "-1" }, "InstrumentPriceChange_old_positive"],
    ["an unchanged price", { oldPrice: "51000", newPrice: "51000" }, "InstrumentPriceChange_changed"],
    ["a blank reason", { reason: "   " }, "InstrumentPriceChange_reason_present"],
  ] as const)("refuses %s (%s)", async (_title, extra, constraint) => {
    await expect(change(extra)).rejects.toThrow(new RegExp(`violates check constraint "${constraint}"`));
  });

  it("refuses UPDATE and DELETE", async () => {
    const row = await change();
    await expect(db.instrumentPriceChange.update({ where: { id: row.id }, data: { reason: "x" } })).rejects.toThrow(/is not allowed: the table is append-only/);
    await expect(db.instrumentPriceChange.delete({ where: { id: row.id } })).rejects.toThrow(/is not allowed: the table is append-only/);
  });
});

describe("Instrument, Watchlist and Swap", () => {
  it("has unique symbols and positive prices", async () => {
    await expect(db.instrument.create({ data: { symbol: "BTC", name: "x", category: "CRYPTO" } })).rejects.toThrow(/Instrument_symbol_key/);
    await expect(db.instrument.create({ data: { symbol: "ETH", name: "x", category: "CRYPTO", price: "0" } })).rejects.toThrow(
      /violates check constraint "Instrument_price_positive"/,
    );
  });

  it("stars an instrument once per user", async () => {
    await db.watchlist.create({ data: { userId, instrumentId } });
    await expect(db.watchlist.create({ data: { userId, instrumentId } })).rejects.toThrow(/Watchlist_pkey/);
  });

  describe("Swap", () => {
    const swapBase = async () => {
      const usd = await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } });
      const btc = await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } });
      return { userId, accountId, fromAssetId: usd.id, toAssetId: btc.id, fromAmount: "100", toAmount: "0.002", fromPriceUsd: "1", toPriceUsd: "50000" };
    };

    it("refuses a swap between one asset", async () => {
      const base = await swapBase();
      await expect(db.swap.create({ data: { ...base, toAssetId: base.fromAssetId, idempotencyKey: "s1" } })).rejects.toThrow(
        /violates check constraint "Swap_distinct_assets"/,
      );
    });

    it.each([
      ["fromAmount", { fromAmount: "0" }],
      ["toAmount", { toAmount: "0" }],
      ["fromPriceUsd", { fromPriceUsd: "0" }],
      ["toPriceUsd", { toPriceUsd: "0" }],
      ["a negative toAmount", { toAmount: "-1" }],
    ] as const)("refuses a non-positive %s", async (_name, patch) => {
      const base = await swapBase();
      await expect(db.swap.create({ data: { ...base, ...patch, idempotencyKey: "s2" } })).rejects.toThrow(
        /violates check constraint "Swap_amounts_positive"/,
      );
    });

    it("refuses a repeated idempotency key", async () => {
      const base = await swapBase();
      await db.swap.create({ data: { ...base, idempotencyKey: "dup" } });
      await expect(db.swap.create({ data: { ...base, idempotencyKey: "dup" } })).rejects.toThrow(/Swap_idempotencyKey_key/);
    });

    it("is never changed or deleted", async () => {
      const base = await swapBase();
      const swap = await db.swap.create({ data: { ...base, idempotencyKey: "s3" } });
      await expect(db.swap.update({ where: { id: swap.id }, data: { toAmount: "1" } })).rejects.toThrow(/UPDATE on "Swap" is not allowed/);
      await expect(db.swap.delete({ where: { id: swap.id } })).rejects.toThrow(/DELETE on "Swap" is not allowed/);
      expect(await db.swap.count()).toBe(1);
    });
  });

  it("accepts the new ledger entry types", async () => {
    const usd = await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } });
    for (const type of ["TRADE_OPEN", "TRADE_CLOSE", "SWAP"] as const) {
      await db.ledgerEntry.create({ data: { accountId, assetId: usd.id, bucket: "AVAILABLE", amount: "1", usdPrice: "1", type, groupId: `g-${type}` } });
    }
    expect(await db.ledgerEntry.count()).toBe(3);
  });
});
