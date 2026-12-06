import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit } from "@/lib/ledger/admin";
import { holdFunds, releaseHold, settleHold } from "@/lib/ledger/holds";
import { InsufficientFundsError, ValidationError } from "@/lib/ledger/errors";
import { reconcile } from "@/lib/ledger/reconcile";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let accountId: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  const admin = (await createUser("ADMIN")).user.id;
  accountId = (await createUser()).accountIds.REAL;
  await adminCredit(db, { actorId: admin, accountId, symbol: "USD", amount: "100", reason: "seed" });
});

async function bal(bucket: "AVAILABLE" | "LOCKED") {
  const asset = await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } });
  const row = await db.balance.findUnique({ where: { accountId_assetId_bucket: { accountId, assetId: asset.id, bucket } } });
  return row?.amount.toFixed() ?? "0";
}

describe("holds", () => {
  it("locks funds without changing the total", async () => {
    const result = await holdFunds(db, { accountId, symbol: "USD", amount: "30", reference: "withdrawal:1" });
    expect(result.entries.map((e) => [e.bucket, e.amount.toFixed(), e.type])).toEqual([
      ["AVAILABLE", "-30", "HOLD"],
      ["LOCKED", "30", "HOLD"],
    ]);
    expect(new Set(result.entries.map((e) => e.groupId)).size).toBe(1);
    expect(await bal("AVAILABLE")).toBe("70");
    expect(await bal("LOCKED")).toBe("30");
  });

  it("cannot lock more than is available, and writes nothing", async () => {
    await expect(holdFunds(db, { accountId, symbol: "USD", amount: "100.01" })).rejects.toThrow(InsufficientFundsError);
    expect(await bal("AVAILABLE")).toBe("100");
    expect(await bal("LOCKED")).toBe("0");
  });

  it("release returns the funds", async () => {
    await holdFunds(db, { accountId, symbol: "USD", amount: "30" });
    await releaseHold(db, { accountId, symbol: "USD", amount: "30" });
    expect(await bal("AVAILABLE")).toBe("100");
    expect(await bal("LOCKED")).toBe("0");
  });

  it("settle removes locked funds for good", async () => {
    await holdFunds(db, { accountId, symbol: "USD", amount: "30" });
    const result = await settleHold(db, { accountId, symbol: "USD", amount: "30" });
    expect(result.entries[0]).toMatchObject({ bucket: "LOCKED", type: "WITHDRAWAL" });
    expect(await bal("AVAILABLE")).toBe("70");
    expect(await bal("LOCKED")).toBe("0");
  });

  it("cannot release or settle more than is locked", async () => {
    await holdFunds(db, { accountId, symbol: "USD", amount: "10" });
    await expect(releaseHold(db, { accountId, symbol: "USD", amount: "11" })).rejects.toThrow(InsufficientFundsError);
    await expect(settleHold(db, { accountId, symbol: "USD", amount: "11" })).rejects.toThrow(InsufficientFundsError);
    expect(await bal("LOCKED")).toBe("10");
  });

  it("rejects non-positive amounts", async () => {
    await expect(holdFunds(db, { accountId, symbol: "USD", amount: "-5" })).rejects.toThrow(ValidationError);
    await expect(holdFunds(db, { accountId, symbol: "USD", amount: "0" })).rejects.toThrow(ValidationError);
  });

  it("keeps the cache identical to the ledger", async () => {
    await holdFunds(db, { accountId, symbol: "USD", amount: "40" });
    await releaseHold(db, { accountId, symbol: "USD", amount: "15" });
    await settleHold(db, { accountId, symbol: "USD", amount: "25" });
    expect(await reconcile(db, accountId)).toEqual([]);
  });
});
