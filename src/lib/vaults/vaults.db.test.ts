import { beforeEach, describe, expect, it } from "vitest";
import { InsufficientFundsError, ValidationError } from "@/lib/ledger/errors";
import { reconcile } from "@/lib/ledger/reconcile";
import { createWithdrawalCode } from "@/lib/transfers/codes";
import { requestWithdrawal } from "@/lib/transfers/request";
import { addToVault, OVER_VAULT, removeFromVault, vaultHoldings, type VaultInput } from "@/lib/vaults";
import { db, resetDb } from "@/test/db";
import { createUser, fund, seedTestAssets } from "@/test/fixtures";

let admin: string;
let userId: string;
let real: string;
let demo: string;
let n = 0;

const input = (extra: Partial<VaultInput> = {}): VaultInput => ({ userId, mode: "REAL", symbol: "USD", amount: "40", idempotencyKey: `v-${++n}`, ...extra });
const bal = async (accountId: string, symbol: string, bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId, bucket, asset: { symbol } } }))?.amount.toFixed() ?? "0";

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  real = u.accountIds.REAL;
  demo = u.accountIds.DEMO;
  await fund(real, "USD", "100");
  await fund(demo, "USD", "100");
});

describe("cold storage", () => {
  it("adds to the vault, derives the total from the ledger and records the audit row", async () => {
    await addToVault(db, input());
    expect(await bal(real, "USD", "AVAILABLE")).toBe("60");
    expect(await bal(real, "USD", "LOCKED")).toBe("40");
    const holdings = await vaultHoldings(db, real);
    expect(holdings).toHaveLength(1);
    expect(holdings[0].symbol).toBe("USD");
    expect(holdings[0].amount.toFixed()).toBe("40");
    expect(await db.ledgerEntry.count({ where: { type: "VAULT_LOCK" } })).toBe(2);
    expect(await db.auditLog.count({ where: { action: "vault.lock", userId } })).toBe(1);
    expect(await reconcile(db, real)).toEqual([]);
  });

  it("moves funds back and the total returns to zero", async () => {
    await addToVault(db, input());
    await removeFromVault(db, input({ amount: "15" }));
    expect((await vaultHoldings(db, real))[0].amount.toFixed()).toBe("25");
    await removeFromVault(db, input({ amount: "25" }));
    expect(await vaultHoldings(db, real)).toEqual([]);
    expect(await bal(real, "USD", "AVAILABLE")).toBe("100");
    expect(await bal(real, "USD", "LOCKED")).toBe("0");
    expect(await db.auditLog.count({ where: { action: "vault.unlock" } })).toBe(2);
  });

  it("works on the demo account and keeps the two accounts apart", async () => {
    await addToVault(db, input({ mode: "DEMO", amount: "10" }));
    expect(await vaultHoldings(db, real)).toEqual([]);
    expect((await vaultHoldings(db, demo))[0].amount.toFixed()).toBe("10");
    await expect(removeFromVault(db, input({ mode: "REAL", amount: "5" }))).rejects.toThrow(OVER_VAULT);
  });

  it("refuses to add more than the available balance", async () => {
    await expect(addToVault(db, input({ amount: "100.01" }))).rejects.toBeInstanceOf(InsufficientFundsError);
    expect(await db.ledgerEntry.count({ where: { type: "VAULT_LOCK" } })).toBe(0);
  });

  it("refuses to take out more than the vault holds, even when the wallet has plenty", async () => {
    await addToVault(db, input({ amount: "10" }));
    await expect(removeFromVault(db, input({ amount: "10.01" }))).rejects.toThrow(OVER_VAULT);
    expect(await bal(real, "USD", "LOCKED")).toBe("10");
    expect(await db.ledgerEntry.count({ where: { type: "VAULT_UNLOCK" } })).toBe(0);
  });

  it("refuses zero, negative and unknown inputs", async () => {
    await expect(addToVault(db, input({ amount: "0" }))).rejects.toBeInstanceOf(ValidationError);
    await expect(addToVault(db, input({ amount: "-5" }))).rejects.toBeInstanceOf(ValidationError);
    await expect(addToVault(db, input({ symbol: "  " }))).rejects.toBeInstanceOf(ValidationError);
    await expect(addToVault(db, input({ symbol: "NOPE" }))).rejects.toThrow();
  });

  it("replays an add and a remove with the same key without moving money twice", async () => {
    const add = input({ idempotencyKey: "same-add" });
    await addToVault(db, add);
    expect((await addToVault(db, add)).replayed).toBe(true);
    expect(await bal(real, "USD", "LOCKED")).toBe("40");
    const out = input({ amount: "40", idempotencyKey: "same-out" });
    await removeFromVault(db, out);
    // the vault is empty now; a replay must not be measured against the reduced total
    expect((await removeFromVault(db, out)).replayed).toBe(true);
    expect(await bal(real, "USD", "AVAILABLE")).toBe("100");
    expect(await db.ledgerEntry.count({ where: { type: "VAULT_UNLOCK" } })).toBe(2);
  });

  it("lets only one of two simultaneous removals of the whole vault through", async () => {
    await addToVault(db, input());
    const results = await Promise.allSettled([removeFromVault(db, input({ amount: "40" })), removeFromVault(db, input({ amount: "40" }))]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await bal(real, "USD", "LOCKED")).toBe("0");
    expect(await bal(real, "USD", "AVAILABLE")).toBe("100");
    expect(await reconcile(db, real)).toEqual([]);
  });

  it("keeps vaulted funds out of a withdrawal until they are moved back", async () => {
    await addToVault(db, input({ amount: "100" }));
    const withdraw = async (amount: string, key: string) => {
      const code = `WD-${key}`;
      await createWithdrawalCode(db, { actorId: admin, code });
      return requestWithdrawal(db, { userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: "Account 12345678, Test Bank, SWIFT TESTGB2L", amount, code, idempotencyKey: key });
    };
    await expect(withdraw("10", "w-1")).rejects.toBeInstanceOf(InsufficientFundsError);
    await removeFromVault(db, input({ amount: "30" }));
    await expect(withdraw("40", "w-2")).rejects.toBeInstanceOf(InsufficientFundsError);
    await withdraw("30", "w-3");
    expect(await bal(real, "USD", "AVAILABLE")).toBe("0");
    expect((await vaultHoldings(db, real))[0].amount.toFixed()).toBe("70");
  });
});
