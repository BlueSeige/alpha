import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit, adminDebit } from "@/lib/ledger/admin";
import { getBalances, getTotalValueUsd } from "@/lib/ledger/balances";
import { holdFunds } from "@/lib/ledger/holds";
import { listEntries } from "@/lib/ledger/history";
import { reconcile } from "@/lib/ledger/reconcile";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;
let accountId: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  accountId = (await createUser()).accountIds.REAL;
});

const credit = (symbol: string, amount: string) =>
  adminCredit(db, { actorId: admin, accountId, symbol, amount, reason: "seed" });

describe("balances", () => {
  it("values holdings at current prices, largest first, hiding zero holdings", async () => {
    await credit("USD", "1000");
    await credit("BTC", "0.1");
    await credit("ETH", "1");
    await adminDebit(db, { actorId: admin, accountId, symbol: "ETH", amount: "1", reason: "gone" });
    await holdFunds(db, { accountId, symbol: "USD", amount: "200" });

    const holdings = await getBalances(db, accountId);
    expect(holdings.map((h) => h.symbol)).toEqual(["BTC", "USD"]);
    expect(holdings[0].valueUsd.toFixed()).toBe("4500");
    expect(holdings[1]).toMatchObject({ symbol: "USD" });
    expect(holdings[1].available.toFixed()).toBe("800");
    expect(holdings[1].locked.toFixed()).toBe("200");
    expect(holdings[1].total.toFixed()).toBe("1000");
    expect((await getTotalValueUsd(db, accountId)).toFixed()).toBe("5500");
  });

  it("an account with no money is worth zero", async () => {
    expect(await getBalances(db, accountId)).toEqual([]);
    expect((await getTotalValueUsd(db, accountId)).toFixed()).toBe("0");
  });

  it("reflects a price change immediately", async () => {
    await credit("BTC", "1");
    await db.asset.update({ where: { symbol: "BTC" }, data: { priceUsd: "50000" } });
    expect((await getTotalValueUsd(db, accountId)).toFixed()).toBe("50000");
  });
});

describe("history", () => {
  it("pages through entries newest first without overlap and filters by type", async () => {
    for (let i = 1; i <= 5; i++) await credit("USD", String(i));
    await holdFunds(db, { accountId, symbol: "USD", amount: "1" });

    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await listEntries(db, accountId, { limit: 4, cursor });
      seen.push(...page.entries.map((e) => e.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);

    const holds = await listEntries(db, accountId, { types: ["HOLD"] });
    expect(holds.entries).toHaveLength(2);
    expect(holds.nextCursor).toBeNull();
    expect(holds.entries[0].asset.symbol).toBe("USD");
  });
});

describe("reconcile", () => {
  it("is empty after a mixed sequence of operations", async () => {
    await credit("USD", "500");
    await credit("BTC", "0.5");
    await adminDebit(db, { actorId: admin, accountId, symbol: "USD", amount: "120", reason: "x" });
    await holdFunds(db, { accountId, symbol: "USD", amount: "80" });
    expect(await reconcile(db, accountId)).toEqual([]);
  });

  it("detects a tampered balance cache", async () => {
    await credit("USD", "50");
    await db.$executeRaw`UPDATE "Balance" SET "amount" = "amount" + 1 WHERE "accountId" = ${accountId}`;
    const diffs = await reconcile(db, accountId);
    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toMatchObject({ bucket: "AVAILABLE", ledger: "50", cached: "51" });
  });
});
