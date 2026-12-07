import { beforeEach, describe, expect, it } from "vitest";
import { restrictUser } from "@/lib/admin/restrictions";
import { InsufficientFundsError } from "@/lib/ledger/errors";
import { reconcile } from "@/lib/ledger/reconcile";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { convert, type ConvertInput } from "@/lib/trades/swap";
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

const held = async (accountId: string, symbol: string) =>
  (await db.balance.findFirst({ where: { accountId, bucket: "AVAILABLE", asset: { symbol } } }))?.amount.toFixed() ?? "0";
const swap = (extra: Partial<ConvertInput> = {}) =>
  convert(db, feed, { userId, mode: "DEMO", from: "USD", to: "BTC", amount: "100", idempotencyKey: `c-${++n}`, now: T0, ...extra });
const nothingWritten = async () => {
  expect(await db.swap.count()).toBe(0);
  expect(await db.ledgerEntry.count({ where: { type: "SWAP" } })).toBe(0);
  expect(await held(demo, "USD")).toBe("1000");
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
  await fund(demo, "BTC", "0.01");
  await fund(real, "USD", "200");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "30000");
  feed.prices.set("ETHUSDT", "2500");
});

describe("convert", () => {
  it("posts both legs and a swap row, rounding the received amount down to the asset's scale", async () => {
    const { swap: row, replayed } = await swap();
    expect(replayed).toBe(false);
    expect(row.fromAmount.toFixed()).toBe("100");
    expect(row.toAmount.toFixed()).toBe("0.00333333");
    expect(row.fromPriceUsd.toFixed()).toBe("1");
    expect(row.toPriceUsd.toFixed()).toBe("30000");
    expect(await held(demo, "USD")).toBe("900");
    expect(await held(demo, "BTC")).toBe("0.01333333");
    const legs = await db.ledgerEntry.findMany({ where: { type: "SWAP" }, orderBy: { legIndex: "asc" }, include: { asset: true } });
    expect(legs.map((leg) => [leg.asset.symbol, leg.bucket, leg.amount.toFixed(), leg.idempotencyKey])).toEqual([
      ["USD", "AVAILABLE", "-100", `swap:c-${n}`],
      ["BTC", "AVAILABLE", "0.00333333", `swap:c-${n}`],
    ]);
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("converts crypto to fiat at 4 decimals and crypto to crypto", async () => {
    feed.prices.set("BTCUSDT", "50000.5");
    await swap({ from: "BTC", to: "USD", amount: "0.00012345" });
    expect(await held(demo, "USD")).toBe("1006.1725"); // 0.00012345 x 50000.5 = 6.172561725, rounded down
    await swap({ from: "BTC", to: "ETH", amount: "0.001", now: new Date(T0.getTime() + 5_000) });
    expect(await held(demo, "ETH")).toBe("0.0200002"); // 0.001 x 50000.5 / 2500
  });

  it("treats USDT as exactly one dollar", async () => {
    await fund(demo, "USDT", "10");
    await swap({ from: "USDT", to: "USD", amount: "10" });
    expect(await held(demo, "USD")).toBe("1010");
  });

  it("uses the real account in real mode", async () => {
    await swap({ mode: "REAL", amount: "50" });
    expect(await held(real, "USD")).toBe("150");
    expect(await held(demo, "USD")).toBe("1000");
  });

  it("refuses less than $1, an amount that rounds to nothing, too many decimals and the same asset twice", async () => {
    await expect(swap({ amount: "0.99" })).rejects.toThrow("The minimum conversion is $1.00");
    await expect(swap({ from: "BTC", to: "USD", amount: "0.00001" })).rejects.toThrow("The minimum conversion is $1.00"); // $0.30
    feed.prices.set("ETHUSDT", "100000000000");
    // A later moment, so the price service reads the feed again instead of serving its 3-second cache.
    await expect(swap({ to: "ETH", amount: "1", now: new Date(T0.getTime() + 5_000) })).rejects.toThrow("That amount is too small to convert");
    await expect(swap({ amount: "1.00001" })).rejects.toThrow("Amount has too many decimal places (maximum 4)");
    await expect(swap({ to: "USD" })).rejects.toThrow("Choose two different assets");
    await nothingWritten();
  });

  it("refuses a stock, an asset without a live price and a stale price", async () => {
    await expect(swap({ to: "AAPL" })).rejects.toThrow("Stocks cannot be converted");
    await expect(swap({ to: "USDC" })).rejects.toThrow("USDC has no live price and cannot be converted");
    await db.instrument.update({ where: { symbol: "BTC" }, data: { price: "30000", priceUpdatedAt: new Date(T0.getTime() - 16_000) } });
    feed.failTickers = true;
    await expect(swap()).rejects.toThrow(PriceUnavailableError);
    await nothingWritten();
  });

  it("refuses more than the available balance and a user whose trading is locked", async () => {
    await expect(swap({ amount: "1000.0001" })).rejects.toThrow(InsufficientFundsError);
    await restrictUser(db, { actorId: admin, userId, kind: "TRADING_LOCKED", reason: "risk review" });
    await expect(swap()).rejects.toThrow("Trading is locked: risk review");
    await nothingWritten();
  });

  it("replays a repeated key without converting twice", async () => {
    const first = await swap({ idempotencyKey: "once" });
    const again = await swap({ idempotencyKey: "once" });
    expect(again.replayed).toBe(true);
    expect(again.swap.id).toBe(first.swap.id);
    expect(await held(demo, "USD")).toBe("900");
  });
});
