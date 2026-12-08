import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restrictUser } from "@/lib/admin/restrictions";
import { InsufficientFundsError, ValidationError } from "@/lib/ledger/errors";
import { runPosting } from "@/lib/ledger/post";
import { reconcile } from "@/lib/ledger/reconcile";
import { buyStock, listStocks, sellStock } from "@/lib/investing/stocks";
import { setStockPrice } from "@/lib/markets/admin-prices";
import { db, resetDb } from "@/test/db";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

let admin: string;
let userId: string;
let real: string;
let demo: string;
let n = 0;

const buy = (extra: Record<string, string> = {}) => buyStock(db, { userId, mode: "REAL", symbol: "AAPL", usdAmount: "100", idempotencyKey: `b-${++n}`, ...extra });
const sell = (extra: Record<string, string> = {}) => sellStock(db, { userId, mode: "REAL", symbol: "AAPL", quantity: "0.1", idempotencyKey: `s-${++n}`, ...extra });
const bal = async (accountId: string, symbol: string) =>
  (await db.balance.findFirst({ where: { accountId, bucket: "AVAILABLE", asset: { symbol } } }))?.amount.toFixed() ?? "0";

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

describe("buyStock and sellStock at the admin price", () => {
  it("buys at the indicative price, spending all the USD and rounding the quantity down", async () => {
    const { swap, replayed } = await buy({ usdAmount: "100" });
    expect(replayed).toBe(false);
    expect(swap.toAmount.toFixed()).toBe("0.333333"); // 100 / 300 at scale 6
    expect(await bal(real, "USD")).toBe("900");
    expect(await bal(real, "AAPL")).toBe("0.333333");
    expect(await db.auditLog.count({ where: { action: "stock.buy", userId } })).toBe(1);
    expect(await reconcile(db, real)).toEqual([]);
  });

  it("sells at the price and rounds the USD down to the cent scale", async () => {
    await buy({ usdAmount: "300" });
    await sell({ quantity: "0.333333" });
    expect(await bal(real, "USD")).toBe("799.9999"); // 0.333333 x 300 = 99.9999
    expect(await bal(real, "AAPL")).toBe("0.666667");
    expect(await db.auditLog.count({ where: { action: "stock.sell" } })).toBe(1);
  });

  it("follows a price set by the admin in simulation mode, for both buy and sell", async () => {
    vi.stubEnv("SIMULATION_MODE", "true");
    await setStockPrice(db, { actorId: admin, symbol: "AAPL", price: "400", reason: "Scene" });
    await buy({ usdAmount: "200" });
    expect(await bal(real, "AAPL")).toBe("0.5");
    await setStockPrice(db, { actorId: admin, symbol: "AAPL", price: "500", reason: "Rally" });
    await sell({ quantity: "0.5" });
    expect(await bal(real, "USD")).toBe("1050"); // 1000 - 200 + 0.5 x 500
    const aapl = await db.instrument.findUniqueOrThrow({ where: { symbol: "AAPL" } });
    expect(aapl.change24h?.toFixed()).toBe("25"); // 400 -> 500
  });

  it("enforces the $1 minimum and refuses bad amounts", async () => {
    await expect(buy({ usdAmount: "0.99" })).rejects.toThrow(/minimum purchase/);
    await expect(buy({ usdAmount: "0" })).rejects.toBeInstanceOf(ValidationError);
    await expect(buy({ usdAmount: "abc" })).rejects.toBeInstanceOf(ValidationError);
    expect(await db.swap.count()).toBe(0);
  });

  it("refuses to sell more than held and to buy with more USD than available", async () => {
    await buy({ usdAmount: "30" });
    await expect(sell({ quantity: "0.2" })).rejects.toBeInstanceOf(InsufficientFundsError);
    await expect(buy({ usdAmount: "5000" })).rejects.toBeInstanceOf(InsufficientFundsError);
    expect(await db.swap.count()).toBe(1);
    expect(await db.auditLog.count({ where: { action: { in: ["stock.buy", "stock.sell"] } } })).toBe(1);
  });

  it("refuses non-stock assets", async () => {
    await expect(buy({ symbol: "BTC" })).rejects.toThrow(/Only stocks/);
    await expect(sell({ symbol: "USD" })).rejects.toThrow(/Only stocks/);
  });

  it("works on the demo account without touching the real one", async () => {
    await buy({ mode: "DEMO" });
    expect(await bal(demo, "AAPL")).toBe("0.333333");
    expect(await bal(real, "AAPL")).toBe("0");
  });

  it("replays its own key and refuses another user's key", async () => {
    const first = await buy({ idempotencyKey: "same" });
    const again = await buy({ idempotencyKey: "same" });
    expect(again.replayed).toBe(true);
    expect(again.swap.id).toBe(first.swap.id);
    expect(await bal(real, "USD")).toBe("900");
    const other = await createUser();
    await expect(buyStock(db, { userId: other.user.id, mode: "REAL", symbol: "AAPL", usdAmount: "10", idempotencyKey: "same" })).rejects.toThrow(/different request/);
  });

  it("runs two simultaneous buys with one key once", async () => {
    const results = await Promise.allSettled([buy({ idempotencyKey: "race" }), buy({ idempotencyKey: "race" })]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await db.swap.count()).toBe(1);
    expect(await bal(real, "USD")).toBe("900");
  });

  it("is refused for a user whose trading is locked", async () => {
    await restrictUser(db, { actorId: admin, userId, kind: "TRADING_LOCKED", reason: "Review" });
    await expect(buy()).rejects.toThrow();
    expect(await db.swap.count()).toBe(0);
  });

  it("lists held stocks first with the holding and its value", async () => {
    await db.asset.create({ data: { symbol: "MSFT", name: "Microsoft", kind: "STOCK", scale: 6, priceUsd: "400" } });
    await buy({ symbol: "MSFT", usdAmount: "200" });
    const rows = await listStocks(db, userId, "REAL");
    expect(rows.map((row) => row.symbol)).toEqual(["MSFT", "AAPL"]);
    expect(rows[0]).toMatchObject({ quantity: "0.5", valueUsd: "200" });
  });

  it("counts only the available bucket as the sellable quantity, not cold storage", async () => {
    await fund(real, "AAPL", "3");
    await runPosting(db, {
      legs: [{ accountId: real, symbol: "AAPL", bucket: "AVAILABLE", amount: "-1" }, { accountId: real, symbol: "AAPL", bucket: "LOCKED", amount: "1" }],
      type: "HOLD",
    });
    const aapl = (await listStocks(db, userId, "REAL")).find((row) => row.symbol === "AAPL");
    expect(aapl).toMatchObject({ quantity: "2", valueUsd: "600" });
    // The pre-filled sell quantity must be sellable.
    await expect(sell({ quantity: aapl!.quantity })).resolves.toBeDefined();
    await expect(sell({ quantity: "0.5" })).rejects.toBeInstanceOf(InsufficientFundsError);
  });
});

describe("setStockPrice", () => {
  const price = (extra: Partial<Parameters<typeof setStockPrice>[1]> = {}) =>
    setStockPrice(db, { actorId: admin, symbol: "AAPL", price: "330", reason: "Scene", ...extra });

  it("is refused outside simulation mode and writes nothing", async () => {
    await expect(price()).rejects.toThrow(/imulation/);
    expect((await db.asset.findUniqueOrThrow({ where: { symbol: "AAPL" } })).priceUsd.toFixed()).toBe("300");
    expect(await db.auditLog.count({ where: { action: "asset.price_set" } })).toBe(0);
  });

  it("updates the price, the instrument change figure and the audit row in simulation mode", async () => {
    vi.stubEnv("SIMULATION_MODE", "true");
    expect(await price()).toEqual({ symbol: "AAPL", oldPrice: "300", newPrice: "330" });
    const asset = await db.asset.findUniqueOrThrow({ where: { symbol: "AAPL" } });
    expect(asset).toMatchObject({ priceSource: "SIMULATION" });
    expect(asset.priceUsd.toFixed()).toBe("330");
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "AAPL" } })).change24h?.toFixed()).toBe("10");
    expect(await db.auditLog.count({ where: { action: "asset.price_set", actorId: admin } })).toBe(1);
  });

  it("refuses a non-admin, a non-stock, an unchanged price, a blank reason and a bad price", async () => {
    vi.stubEnv("SIMULATION_MODE", "true");
    await expect(price({ actorId: userId })).rejects.toThrow();
    await expect(price({ symbol: "BTC" })).rejects.toThrow(/not a stock/);
    await expect(price({ symbol: "NOPE" })).rejects.toThrow();
    await expect(price({ price: "300" })).rejects.toThrow(/unchanged/);
    await expect(price({ reason: " " })).rejects.toThrow();
    await expect(price({ price: "0" })).rejects.toThrow();
    await expect(price({ price: "-3" })).rejects.toThrow();
    expect((await db.asset.findUniqueOrThrow({ where: { symbol: "AAPL" } })).priceUsd.toFixed()).toBe("300");
  });
});
