import { beforeEach, describe, expect, it } from "vitest";
import { InsufficientFundsError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { runPosting } from "@/lib/ledger/post";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let accountId: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  accountId = (await createUser()).accountIds.REAL;
});

const credit = (amount: string, extra: Record<string, unknown> = {}, symbol = "USD") =>
  runPosting(db, {
    legs: [{ accountId, symbol, bucket: "AVAILABLE", amount }],
    type: "ADMIN_ADJUSTMENT",
    ...extra,
  });

async function available(symbol = "USD") {
  const asset = await db.asset.findUniqueOrThrow({ where: { symbol } });
  const row = await db.balance.findUnique({
    where: { accountId_assetId_bucket: { accountId, assetId: asset.id, bucket: "AVAILABLE" } },
  });
  return row?.amount.toFixed() ?? "none";
}

describe("post", () => {
  it("writes the entry, the balance and the price snapshot together", async () => {
    const result = await credit("100", { actorId: "admin-1", reason: "seed money", reference: "ref:1" });
    expect(result.replayed).toBe(false);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({ bucket: "AVAILABLE", type: "ADMIN_ADJUSTMENT", actorId: "admin-1", reason: "seed money", reference: "ref:1" });
    expect(result.entries[0].usdPrice.toFixed()).toBe("1");
    expect(await available()).toBe("100");
  });

  it("snapshots the asset price at posting time", async () => {
    const result = await credit("0.5", {}, "BTC");
    expect(result.entries[0].usdPrice.toFixed()).toBe("45000");
  });

  it("lets a debit through when the balance covers it", async () => {
    await credit("10");
    await credit("-4");
    expect(await available()).toBe("6");
    await credit("-6");
    expect(await available()).toBe("0");
  });

  it("refuses to overdraw and leaves nothing behind", async () => {
    await expect(credit("-10")).rejects.toThrow(InsufficientFundsError);
    expect(await db.ledgerEntry.count()).toBe(0);
    expect(await available()).toBe("none");
  });

  it("rolls back every leg when one leg fails", async () => {
    await expect(
      runPosting(db, {
        legs: [
          { accountId, symbol: "BTC", bucket: "AVAILABLE", amount: "1" },
          { accountId, symbol: "USD", bucket: "AVAILABLE", amount: "-10" },
        ],
        type: "ADMIN_ADJUSTMENT",
      }),
    ).rejects.toThrow(InsufficientFundsError);
    expect(await db.ledgerEntry.count()).toBe(0);
    expect(await available("BTC")).toBe("none");
  });

  it.each(["1e3", "0", "-0", "", "0.000000001", "1000000000000000000"])("rejects the amount %j and writes nothing", async (bad) => {
    await expect(credit(bad, {}, "BTC")).rejects.toThrow(ValidationError);
    expect(await db.ledgerEntry.count()).toBe(0);
  });

  it("rejects empty postings, unknown or disabled assets and unknown accounts", async () => {
    await expect(runPosting(db, { legs: [], type: "ADMIN_ADJUSTMENT" })).rejects.toThrow(ValidationError);
    await expect(credit("1", {}, "NOPE")).rejects.toThrow(NotFoundError);
    await db.asset.update({ where: { symbol: "AAPL" }, data: { enabled: false } });
    await expect(credit("1", {}, "AAPL")).rejects.toThrow(/disabled/);
    await expect(
      runPosting(db, { legs: [{ accountId: "missing", symbol: "USD", bucket: "AVAILABLE", amount: "1" }], type: "ADMIN_ADJUSTMENT" }),
    ).rejects.toThrow(NotFoundError);
  });

  it("replays an idempotency key without posting twice", async () => {
    const first = await credit("100", { idempotencyKey: "k1" });
    const second = await credit("100", { idempotencyKey: "k1" });
    expect(second.replayed).toBe(true);
    expect(second.groupId).toBe(first.groupId);
    expect(await db.ledgerEntry.count()).toBe(1);
    expect(await available()).toBe("100");
  });

  it("refuses to replay a key for a different request and leaves the first posting alone", async () => {
    const other = (await createUser()).accountIds.REAL;
    const first = await credit("100", { idempotencyKey: "mix" });
    const different = [
      () => credit("500", { idempotencyKey: "mix" }),
      () => credit("100", { idempotencyKey: "mix" }, "BTC"),
      () => credit("100", { idempotencyKey: "mix", type: "DEPOSIT" }),
      () => runPosting(db, { legs: [{ accountId: other, symbol: "USD", bucket: "AVAILABLE", amount: "100" }], type: "ADMIN_ADJUSTMENT", idempotencyKey: "mix" }),
      () => runPosting(db, { legs: [{ accountId, symbol: "USD", bucket: "LOCKED", amount: "100" }], type: "ADMIN_ADJUSTMENT", idempotencyKey: "mix" }),
      () =>
        runPosting(db, {
          legs: [
            { accountId, symbol: "USD", bucket: "AVAILABLE", amount: "100" },
            { accountId, symbol: "USD", bucket: "AVAILABLE", amount: "1" },
          ],
          type: "ADMIN_ADJUSTMENT",
          idempotencyKey: "mix",
        }),
    ];
    for (const attempt of different) await expect(attempt()).rejects.toThrow(/idempotency key/i);
    // an identical request, even with the amount written differently, still replays
    const same = await credit("100.00", { idempotencyKey: "mix" });
    expect(same.replayed).toBe(true);
    expect(same.groupId).toBe(first.groupId);
    expect(await db.ledgerEntry.count()).toBe(1);
    expect(await available()).toBe("100");
  });

  it("credits exactly once when the same key is submitted concurrently", async () => {
    const results = await Promise.all([credit("100", { idempotencyKey: "race" }), credit("100", { idempotencyKey: "race" })]);
    expect(new Set(results.map((r) => r.groupId)).size).toBe(1);
    expect(results.filter((r) => r.replayed)).toHaveLength(1);
    expect(await db.ledgerEntry.count()).toBe(1);
    expect(await available()).toBe("100");
  });

  it("never lets parallel debits take the balance below zero", async () => {
    await credit("10");
    const attempts = await Promise.allSettled(Array.from({ length: 20 }, () => credit("-1")));
    const ok = attempts.filter((a) => a.status === "fulfilled");
    const failed = attempts.filter((a) => a.status === "rejected");
    expect(ok).toHaveLength(10);
    expect(failed).toHaveLength(10);
    for (const f of failed) expect((f as PromiseRejectedResult).reason).toBeInstanceOf(InsufficientFundsError);
    expect(await available()).toBe("0");
  });
});
