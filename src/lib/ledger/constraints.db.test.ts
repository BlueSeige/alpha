import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "@/test/db";

async function base() {
  const userId = randomUUID();
  await db.user.create({
    data: { id: userId, name: "T", email: `${userId}@example.com`, firstName: "T", lastName: "U", country: "GB", phone: "+442071234567" },
  });
  const account = await db.tradingAccount.create({ data: { userId, mode: "REAL" } });
  const asset = await db.asset.create({ data: { symbol: "USD", name: "US Dollar", kind: "FIAT", scale: 4, priceUsd: "1" } });
  return { userId, account, asset };
}

const entryData = (accountId: string, assetId: string, amount = "5") => ({
  accountId, assetId, bucket: "AVAILABLE" as const, amount, usdPrice: "1", type: "ADMIN_ADJUSTMENT" as const, groupId: randomUUID(),
});

beforeEach(resetDb);

describe("database guarantees", () => {
  it("rejects a negative balance", async () => {
    const { account, asset } = await base();
    await expect(
      db.balance.create({ data: { accountId: account.id, assetId: asset.id, bucket: "AVAILABLE", amount: "-1" } }),
    ).rejects.toThrow();
  });

  it("rejects a zero ledger amount", async () => {
    const { account, asset } = await base();
    await expect(db.ledgerEntry.create({ data: entryData(account.id, asset.id, "0") })).rejects.toThrow();
  });

  it("makes ledger entries append-only", async () => {
    const { account, asset } = await base();
    const entry = await db.ledgerEntry.create({ data: entryData(account.id, asset.id) });
    await expect(db.ledgerEntry.update({ where: { id: entry.id }, data: { reason: "edited" } })).rejects.toThrow(/append-only/);
    await expect(db.ledgerEntry.delete({ where: { id: entry.id } })).rejects.toThrow(/append-only/);
    expect(await db.ledgerEntry.count()).toBe(1);
  });

  it("makes the audit log append-only", async () => {
    const row = await db.auditLog.create({ data: { action: "x", targetType: "t", targetId: "1" } });
    await expect(db.auditLog.update({ where: { id: row.id }, data: { action: "y" } })).rejects.toThrow(/append-only/);
    await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
  });

  it("allows one global deposit address per asset, network and mode", async () => {
    const { asset } = await base();
    const row = { assetId: asset.id, network: "ERC20", mode: "REAL" as const, address: "0xabc" };
    await db.depositAddress.create({ data: row });
    await expect(db.depositAddress.create({ data: row })).rejects.toThrow();
    await db.depositAddress.create({ data: { ...row, mode: "DEMO" } });
  });

  it("allows one override per user, alongside the global address", async () => {
    const { asset, userId } = await base();
    const row = { assetId: asset.id, network: "ERC20", mode: "REAL" as const, address: "0xabc" };
    await db.depositAddress.create({ data: row });
    await db.depositAddress.create({ data: { ...row, userId } });
    await expect(db.depositAddress.create({ data: { ...row, userId } })).rejects.toThrow();
  });
});
