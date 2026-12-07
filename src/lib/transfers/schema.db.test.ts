import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let userId: string;
let assetId: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  userId = (await createUser()).user.id;
  assetId = (await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } })).id;
});

let n = 0;
const make = (extra: Record<string, unknown> = {}) => {
  n += 1;
  return db.transfer.create({
    data: { userId, assetId, kind: "DEPOSIT", method: "BANK", reference: `TRX-${n}`, amount: "100", usdValue: "100", idempotencyKey: `key-${n}`, ...extra } as never,
  });
};

describe("Transfer constraints", () => {
  it("starts pending", async () => {
    expect((await make()).status).toBe("PENDING");
  });

  it("refuses a zero amount", async () => {
    await expect(make({ amount: "0" })).rejects.toThrow();
  });

  it("refuses a decided transfer without a decision time, and a pending one with one", async () => {
    await expect(make({ status: "COMPLETED" })).rejects.toThrow();
    await expect(make({ decidedAt: new Date(), decidedBy: "admin" })).rejects.toThrow();
    await make({ status: "COMPLETED", decidedAt: new Date(), decidedBy: "admin" });
  });

  it("requires a reason on a declined transfer", async () => {
    const decided = { status: "DECLINED", decidedAt: new Date(), decidedBy: "admin" };
    await expect(make(decided)).rejects.toThrow();
    await make({ ...decided, declineReason: "no funds received" });
  });

  it("refuses a repeated idempotency key or reference", async () => {
    await make({ reference: "TRX-SAME", idempotencyKey: "k1" });
    await expect(make({ reference: "TRX-SAME", idempotencyKey: "k2" })).rejects.toThrow();
    await expect(make({ reference: "TRX-OTHER", idempotencyKey: "k1" })).rejects.toThrow();
  });
});

describe("TransferProof", () => {
  it("is stored with its transfer and removed with it", async () => {
    const t = await make();
    await db.transferProof.create({ data: { transferId: t.id, name: "slip.png", contentType: "image/png", size: 3, data: new Uint8Array([1, 2, 3]) } });
    expect(await db.transferProof.count()).toBe(1);
    await db.transfer.delete({ where: { id: t.id } });
    expect(await db.transferProof.count()).toBe(0);
  });

  it("refuses data over 5 MB", async () => {
    const t = await make();
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    await expect(
      db.transferProof.create({ data: { transferId: t.id, name: "big.png", contentType: "image/png", size: big.length, data: big } }),
    ).rejects.toThrow();
  });
});

describe("BankDetail", () => {
  it("allows one entry per country", async () => {
    const row = { recipientName: "R", recipientAddress: "A", accountNumber: "1", routingNumber: "2", bankName: "B" };
    await db.bankDetail.create({ data: { country: "GB", ...row } });
    await expect(db.bankDetail.create({ data: { country: "GB", ...row } })).rejects.toThrow();
    await db.bankDetail.create({ data: { country: "DE", ...row } });
  });
});
