import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit, adminDebit, adminSet, resetDemoAccount } from "@/lib/ledger/admin";
import { InsufficientFundsError, NotAdminError, ValidationError } from "@/lib/ledger/errors";
import { reconcile } from "@/lib/ledger/reconcile";
import { runPosting } from "@/lib/ledger/post";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;
let normal: string;
let userId: string;
let real: string;
let demo: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const target = await createUser("USER");
  normal = target.user.id;
  userId = target.user.id;
  real = target.accountIds.REAL;
  demo = target.accountIds.DEMO;
});

async function bal(accountId: string, symbol: string, bucket: "AVAILABLE" | "LOCKED" = "AVAILABLE") {
  const asset = await db.asset.findUniqueOrThrow({ where: { symbol } });
  const row = await db.balance.findUnique({ where: { accountId_assetId_bucket: { accountId, assetId: asset.id, bucket } } });
  return row?.amount.toFixed() ?? "0";
}

describe("adminCredit / adminDebit", () => {
  it("credits, audits the change and records the actor", async () => {
    const result = await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "250.5", reason: "welcome bonus" });
    expect(result.entries[0]).toMatchObject({ type: "ADMIN_ADJUSTMENT", actorId: admin, reason: "welcome bonus" });
    expect(await bal(real, "USD")).toBe("250.5");
    const audit = await db.auditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "balance.credit", actorId: admin, userId, targetType: "TradingAccount", targetId: real });
    expect(audit[0].meta).toMatchObject({ symbol: "USD", amount: "250.5", mode: "REAL", reason: "welcome bonus" });
  });

  it("debits within the balance and refuses to overdraw, writing neither entry nor audit", async () => {
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "10", reason: "x" });
    await adminDebit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "4", reason: "fee correction" });
    expect(await bal(real, "USD")).toBe("6");
    const before = await db.auditLog.count();
    await expect(adminDebit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "7", reason: "too much" })).rejects.toThrow(InsufficientFundsError);
    expect(await db.auditLog.count()).toBe(before);
    expect(await db.ledgerEntry.count()).toBe(2);
  });

  it("refuses non-admins and unknown actors and writes nothing", async () => {
    await expect(adminCredit(db, { actorId: normal, accountId: real, symbol: "USD", amount: "1", reason: "x" })).rejects.toThrow(NotAdminError);
    await expect(adminCredit(db, { actorId: "ghost", accountId: real, symbol: "USD", amount: "1", reason: "x" })).rejects.toThrow(NotAdminError);
    expect(await db.ledgerEntry.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("requires a reason and a positive, well-formed amount", async () => {
    const base = { actorId: admin, accountId: real, symbol: "USD" };
    await expect(adminCredit(db, { ...base, amount: "1", reason: "  " })).rejects.toThrow(ValidationError);
    await expect(adminCredit(db, { ...base, amount: "-5", reason: "x" })).rejects.toThrow(ValidationError);
    await expect(adminCredit(db, { ...base, amount: "1e3", reason: "x" })).rejects.toThrow(ValidationError);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("is idempotent for a repeated key", async () => {
    const input = { actorId: admin, accountId: real, symbol: "USD", amount: "5", reason: "x", idempotencyKey: "same" };
    await adminCredit(db, input);
    const again = await adminCredit(db, input);
    expect(again.replayed).toBe(true);
    expect(await bal(real, "USD")).toBe("5");
    expect(await db.auditLog.count()).toBe(1);
  });
});

describe("adminSet", () => {
  it("moves the balance up or down to the target and does nothing when already there", async () => {
    const base = { actorId: admin, accountId: real, symbol: "BTC", reason: "correction" };
    await adminSet(db, { ...base, target: "2" });
    expect(await bal(real, "BTC")).toBe("2");
    await adminSet(db, { ...base, target: "0.5" });
    expect(await bal(real, "BTC")).toBe("0.5");
    const noop = await adminSet(db, { ...base, target: "0.5" });
    expect(noop.groupId).toBeNull();
    expect(await db.ledgerEntry.count()).toBe(2);
    expect((await db.auditLog.findMany({ where: { action: "balance.set" } })).length).toBe(2);
  });

  it("allows a target of zero and refuses a negative target", async () => {
    const base = { actorId: admin, accountId: real, symbol: "USD", reason: "x" };
    await adminSet(db, { ...base, target: "5" });
    await adminSet(db, { ...base, target: "0" });
    expect(await bal(real, "USD")).toBe("0");
    await expect(adminSet(db, { ...base, target: "-1" })).rejects.toThrow(ValidationError);
  });

  it("refuses non-admins", async () => {
    await expect(adminSet(db, { actorId: normal, accountId: real, symbol: "USD", target: "5", reason: "x" })).rejects.toThrow(NotAdminError);
  });

  it("sets exactly, with no rounding, on balances of more than 20 significant digits", async () => {
    const base = { actorId: admin, accountId: real, symbol: "BTC", reason: "x" };
    await adminCredit(db, { ...base, amount: "123456789012345.12345678" });
    await adminSet(db, { ...base, target: "0.00000001" });
    expect(await bal(real, "BTC")).toBe("0.00000001");
    await adminSet(db, { ...base, target: "123456789012345.12345679" });
    expect(await bal(real, "BTC")).toBe("123456789012345.12345679");
    expect(await reconcile(db, real)).toEqual([]);
  });

  it("replays its own idempotency key even after the balance has moved on", async () => {
    const base = { actorId: admin, accountId: real, symbol: "USD", reason: "x", idempotencyKey: "set-1" };
    const first = await adminSet(db, { ...base, target: "100" });
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "5", reason: "later" });
    const again = await adminSet(db, { ...base, target: "100" });
    expect(again.replayed).toBe(true);
    expect(again.groupId).toBe(first.groupId);
    expect(await bal(real, "USD")).toBe("105");
    expect(await db.auditLog.count({ where: { action: "balance.set" } })).toBe(1);
  });

  it("refuses an idempotency key that was used for a different account", async () => {
    const other = (await createUser("USER")).accountIds.REAL;
    const key = { idempotencyKey: "set-2" };
    await adminSet(db, { actorId: admin, accountId: real, symbol: "USD", target: "100", reason: "x", ...key });
    await expect(adminSet(db, { actorId: admin, accountId: other, symbol: "USD", target: "100", reason: "x", ...key })).rejects.toThrow(ValidationError);
    expect(await bal(other, "USD")).toBe("0");
  });
});

describe("resetDemoAccount", () => {
  it("zeroes a balance of more than 20 significant digits exactly", async () => {
    await adminCredit(db, { actorId: admin, accountId: demo, symbol: "BTC", amount: "123456789012345.12345678", reason: "x" });
    await resetDemoAccount(db, { actorId: admin, accountId: demo, reason: "reset" });
    expect(await bal(demo, "BTC")).toBe("0");
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("zeroes every available balance of a DEMO account in one group", async () => {
    await adminCredit(db, { actorId: admin, accountId: demo, symbol: "USD", amount: "100", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: demo, symbol: "BTC", amount: "0.25", reason: "x" });
    const result = await resetDemoAccount(db, { actorId: admin, accountId: demo, reason: "monthly reset" });
    expect(result.entries).toHaveLength(2);
    expect(new Set(result.entries.map((e) => e.groupId)).size).toBe(1);
    expect(result.entries.every((e) => e.type === "DEMO_RESET")).toBe(true);
    expect(await bal(demo, "USD")).toBe("0");
    expect(await bal(demo, "BTC")).toBe("0");
    expect(await db.auditLog.count({ where: { action: "demo.reset" } })).toBe(1);
  });

  it("is a no-op on an empty demo account", async () => {
    const result = await resetDemoAccount(db, { actorId: admin, accountId: demo, reason: "x" });
    expect(result.entries).toHaveLength(0);
    expect(result.groupId).toBeNull();
  });

  it("refuses a REAL account", async () => {
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "5", reason: "x" });
    await expect(resetDemoAccount(db, { actorId: admin, accountId: real, reason: "x" })).rejects.toThrow(/DEMO/);
    expect(await bal(real, "USD")).toBe("5");
  });

  it("refuses when funds are locked", async () => {
    await adminCredit(db, { actorId: admin, accountId: demo, symbol: "USD", amount: "50", reason: "x" });
    // Lock 20 directly through the posting engine (the holds helpers arrive in the next task).
    await runPosting(db, {
      legs: [
        { accountId: demo, symbol: "USD", bucket: "AVAILABLE", amount: "-20" },
        { accountId: demo, symbol: "USD", bucket: "LOCKED", amount: "20" },
      ],
      type: "HOLD",
    });
    await expect(resetDemoAccount(db, { actorId: admin, accountId: demo, reason: "x" })).rejects.toThrow(/locked/i);
    expect(await bal(demo, "USD")).toBe("30");
  });

  it("refuses non-admins", async () => {
    await expect(resetDemoAccount(db, { actorId: normal, accountId: demo, reason: "x" })).rejects.toThrow(NotAdminError);
  });
});
