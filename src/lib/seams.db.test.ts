import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAccountBalances } from "@/lib/balances";
import { getAccountSummary } from "@/lib/summary";
import { adminCredit } from "@/lib/ledger/admin";
import { holdFunds, settleHold } from "@/lib/ledger/holds";
import { runPosting } from "@/lib/ledger/post";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
});

describe("getAccountBalances", () => {
  it("is zero for a brand new user", async () => {
    const { user } = await createUser();
    expect(await getAccountBalances(user.id)).toEqual({ DEMO: 0, REAL: 0 });
  });

  it("totals each account's holdings in USD, keeping DEMO and REAL apart", async () => {
    const { user, accountIds } = await createUser();
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "USD", amount: "1000.5", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "BTC", amount: "0.1", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: accountIds.DEMO, symbol: "USD", amount: "25", reason: "x" });
    expect(await getAccountBalances(user.id)).toEqual({ REAL: 5500.5, DEMO: 25 });
  });

  it("counts locked funds as part of the balance", async () => {
    const { user, accountIds } = await createUser();
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "USD", amount: "100", reason: "x" });
    await holdFunds(db, { accountId: accountIds.REAL, symbol: "USD", amount: "40" });
    expect((await getAccountBalances(user.id)).REAL).toBe(100);
  });

  it("creates missing accounts for a legacy user instead of failing", async () => {
    const { user } = await createUser();
    await db.tradingAccount.deleteMany({ where: { userId: user.id } });
    expect(await getAccountBalances(user.id)).toEqual({ DEMO: 0, REAL: 0 });
    expect(await db.tradingAccount.count({ where: { userId: user.id } })).toBe(2);
  });

  it("returns zeros and logs when the lookup fails, so the shell still renders", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await getAccountBalances("no-such-user")).toEqual({ DEMO: 0, REAL: 0 });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("getAccountSummary", () => {
  it("is all zeros for a new user", async () => {
    const { user } = await createUser();
    expect(await getAccountSummary(user.id)).toEqual({ totalDeposits: 0, totalWithdrawals: 0, totalProfits: 0, totalTrades: 0 });
  });

  it("totals REAL deposits and withdrawals in USD at posting-time prices and ignores admin credits and demo money", async () => {
    const { user, accountIds } = await createUser();
    await runPosting(db, { legs: [{ accountId: accountIds.REAL, symbol: "BTC", bucket: "AVAILABLE", amount: "0.1" }], type: "DEPOSIT" });
    await runPosting(db, { legs: [{ accountId: accountIds.DEMO, symbol: "USD", bucket: "AVAILABLE", amount: "999" }], type: "DEPOSIT" });
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "USD", amount: "700", reason: "bonus" });
    await db.asset.update({ where: { symbol: "BTC" }, data: { priceUsd: "60000" } }); // later price changes must not rewrite history
    await holdFunds(db, { accountId: accountIds.REAL, symbol: "USD", amount: "200" });
    await settleHold(db, { accountId: accountIds.REAL, symbol: "USD", amount: "200" });

    expect(await getAccountSummary(user.id)).toEqual({ totalDeposits: 4500, totalWithdrawals: 200, totalProfits: 0, totalTrades: 0 });
  });

  it("returns zeros when the lookup fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await getAccountSummary("no-such-user")).toEqual({ totalDeposits: 0, totalWithdrawals: 0, totalProfits: 0, totalTrades: 0 });
    spy.mockRestore();
  });
});
