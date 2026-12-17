import { beforeEach, describe, expect, it } from "vitest";
import { addDeposit, fundUser, generateHistory, getUserFinancials, listUserHistory, resetDemo, resetUserBalances } from "@/lib/admin/funding";
import { InsufficientFundsError, NotAdminError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { runPosting } from "@/lib/ledger/post";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;
let userId: string;
let ids: { REAL: string; DEMO: string };
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  ids = u.accountIds;
});

const base = () => ({ actorId: admin, userId, reason: "test" });

describe("fundUser", () => {
  it("adds, removes and sets in the chosen mode, each audited with the reason", async () => {
    await fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount: "100" });
    await fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "REMOVE", amount: "30" });
    await fundUser(db, { ...base(), mode: "DEMO", symbol: "BTC", action: "SET", amount: "2.5" });
    const fin = await getUserFinancials(db, admin, userId);
    expect(fin.holdings.REAL.map((h) => [h.symbol, h.available])).toEqual([["USD", "70"]]);
    expect(fin.holdings.DEMO.map((h) => [h.symbol, h.available])).toEqual([["BTC", "2.5"]]);
    expect(await db.auditLog.count({ where: { action: { in: ["balance.credit", "balance.debit", "balance.set"] } } })).toBe(3);
  });

  it("refuses removing more than is available, bad amounts, unknown assets, non-admins, unknown users", async () => {
    await expect(fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "REMOVE", amount: "1" })).rejects.toThrow(InsufficientFundsError);
    await expect(fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount: "1e3" })).rejects.toThrow(ValidationError);
    await expect(fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount: "0" })).rejects.toThrow(ValidationError);
    await expect(fundUser(db, { ...base(), mode: "REAL", symbol: "NOPE", action: "ADD", amount: "1" })).rejects.toThrow(NotFoundError);
    await expect(fundUser(db, { ...base(), actorId: userId, mode: "REAL", symbol: "USD", action: "ADD", amount: "1" })).rejects.toThrow(NotAdminError);
    await expect(fundUser(db, { ...base(), userId: "nope", mode: "REAL", symbol: "USD", action: "ADD", amount: "1" })).rejects.toThrow(NotFoundError);
    await expect(fundUser(db, { ...base(), mode: "BOGUS" as never, symbol: "USD", action: "ADD", amount: "1" })).rejects.toThrow(ValidationError);
    expect(await db.ledgerEntry.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("a double-submitted form (same key) credits once; the same key for another user is refused", async () => {
    const other = await createUser();
    const form = { ...base(), mode: "REAL" as const, symbol: "USD", action: "ADD" as const, amount: "50", idempotencyKey: "form-1" };
    const first = await fundUser(db, form);
    const second = await fundUser(db, form);
    expect(second.replayed).toBe(true);
    expect(second.groupId).toBe(first.groupId);
    expect((await getUserFinancials(db, admin, userId)).holdings.REAL[0].available).toBe("50");
    await expect(fundUser(db, { ...form, userId: other.user.id })).rejects.toThrow(/idempotency key/i);
  });

  it("two admins crediting at once both land; two concurrent debits of the same funds let one through", async () => {
    const admin2 = (await createUser("ADMIN")).user.id;
    await Promise.all([
      fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount: "40" }),
      fundUser(db, { ...base(), actorId: admin2, mode: "REAL", symbol: "USD", action: "ADD", amount: "60" }),
    ]);
    expect((await getUserFinancials(db, admin, userId)).holdings.REAL[0].available).toBe("100");
    const debits = await Promise.allSettled([
      fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "REMOVE", amount: "70" }),
      fundUser(db, { ...base(), actorId: admin2, mode: "REAL", symbol: "USD", action: "REMOVE", amount: "70" }),
    ]);
    expect(debits.filter((d) => d.status === "fulfilled")).toHaveLength(1);
    expect((await getUserFinancials(db, admin, userId)).holdings.REAL[0].available).toBe("30");
  });
});

describe("resetDemo", () => {
  it("zeroes the DEMO account only and refuses non-admins", async () => {
    await fundUser(db, { ...base(), mode: "DEMO", symbol: "USD", action: "ADD", amount: "500" });
    await fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount: "500" });
    await expect(resetDemo(db, { actorId: userId, userId, reason: "x" })).rejects.toThrow(NotAdminError);
    await resetDemo(db, { ...base(), reason: "fresh start" });
    const fin = await getUserFinancials(db, admin, userId);
    expect(fin.holdings.DEMO).toEqual([]);
    expect(fin.holdings.REAL[0].available).toBe("500");
  });
});

describe("getUserFinancials", () => {
  it("totals REAL value, deposits and withdrawals; admin credits are not deposits; locked funds are shown", async () => {
    await fundUser(db, { ...base(), mode: "REAL", symbol: "BTC", action: "ADD", amount: "0.1" });
    await runPosting(db, { legs: [{ accountId: ids.REAL, symbol: "USD", bucket: "AVAILABLE", amount: "200" }], type: "DEPOSIT" });
    await runPosting(db, { legs: [{ accountId: ids.REAL, symbol: "USD", bucket: "AVAILABLE", amount: "-50" }, { accountId: ids.REAL, symbol: "USD", bucket: "LOCKED", amount: "50" }], type: "HOLD" });
    const fin = await getUserFinancials(db, admin, userId);
    expect(fin.real).toMatchObject({ totalValueUsd: "4700", deposits: "200", withdrawals: "0" });
    const usd = fin.holdings.REAL.find((h) => h.symbol === "USD");
    expect(usd).toMatchObject({ available: "150", locked: "50" });
    await expect(getUserFinancials(db, userId, userId)).rejects.toThrow(NotAdminError);
  });
});

describe("listUserHistory", () => {
  it("lists newest first with the actor and reason, pages with a cursor, and is per mode", async () => {
    for (const amount of ["1", "2", "3"]) await fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount, reason: `r${amount}` });
    await fundUser(db, { ...base(), mode: "DEMO", symbol: "USD", action: "ADD", amount: "9" });
    const page1 = await listUserHistory(db, admin, userId, "REAL");
    expect(page1.rows.map((r) => r.amount)).toEqual(["3", "2", "1"]);
    expect(page1.rows[0]).toMatchObject({ type: "ADMIN_ADJUSTMENT", symbol: "USD", bucket: "AVAILABLE", reason: "r3", actorId: admin });
    expect((await listUserHistory(db, admin, userId, "DEMO")).rows).toHaveLength(1);
  });
});

describe("addDeposit", () => {
  it("credits the live account as a DEPOSIT, notifies the user, and audits it", async () => {
    const result = await addDeposit(db, { ...base(), amount: "250" });
    expect(result.replayed).toBe(false);
    expect((await getUserFinancials(db, admin, userId)).real.deposits).toBe("250");
    const entry = await db.ledgerEntry.findFirstOrThrow({ where: { type: "DEPOSIT" }, include: { asset: true } });
    expect(entry).toMatchObject({ bucket: "AVAILABLE", actorId: admin, reason: "test" });
    expect(entry.asset.symbol).toBe("USD");
    expect(entry.amount.toFixed()).toBe("250");
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Deposit received");
    expect(await db.auditLog.count({ where: { action: "deposit.admin_added", targetId: entry.accountId } })).toBe(1);
  });

  it("applies once per idempotency key, uses a standing reason when none is given, and refuses bad input", async () => {
    const form = { ...base(), amount: "100", idempotencyKey: "dep-1" };
    await addDeposit(db, form);
    const second = await addDeposit(db, { ...form, amount: "100" });
    expect(second.replayed).toBe(true);
    expect((await getUserFinancials(db, admin, userId)).real.deposits).toBe("100");
    const fresh = await createUser();
    await addDeposit(db, { actorId: admin, userId: fresh.user.id, amount: "5" });
    const entry = await db.ledgerEntry.findFirstOrThrow({ where: { type: "DEPOSIT", accountId: fresh.accountIds.REAL } });
    expect(entry.reason).toBe("Deposit recorded by an administrator");
    await expect(addDeposit(db, { ...base(), amount: "0" })).rejects.toThrow(ValidationError);
    await expect(addDeposit(db, { ...base(), amount: "-5" })).rejects.toThrow(ValidationError);
    await expect(addDeposit(db, { ...base(), actorId: userId, amount: "5" })).rejects.toThrow(NotAdminError);
    await expect(addDeposit(db, { ...base(), userId: "nope", amount: "5" })).rejects.toThrow(NotFoundError);
  });
});

describe("resetUserBalances", () => {
  it("zeroes the available balances of both accounts but keeps locked funds", async () => {
    await fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount: "400" });
    await fundUser(db, { ...base(), mode: "DEMO", symbol: "BTC", action: "ADD", amount: "1" });
    await runPosting(db, { legs: [{ accountId: ids.REAL, symbol: "USD", bucket: "AVAILABLE", amount: "-60" }, { accountId: ids.REAL, symbol: "USD", bucket: "LOCKED", amount: "60" }], type: "HOLD" });
    const result = await resetUserBalances(db, { ...base(), reason: "clean slate" });
    expect(result.replayed).toBe(false);
    const fin = await getUserFinancials(db, admin, userId);
    expect(fin.holdings.REAL.map((h) => [h.symbol, h.available, h.locked])).toEqual([["USD", "0", "60"]]);
    expect(fin.holdings.DEMO).toEqual([]);
    expect(await db.auditLog.count({ where: { action: "balances.reset", targetId: userId } })).toBe(1);
  });

  it("does nothing when both accounts are already empty, and replays on the same key", async () => {
    const empty = await createUser();
    const result = await resetUserBalances(db, { ...base(), userId: empty.user.id });
    expect(result.entries).toHaveLength(0);
    await fundUser(db, { ...base(), userId: empty.user.id, mode: "REAL", symbol: "USD", action: "ADD", amount: "10" });
    const form = { ...base(), userId: empty.user.id, idempotencyKey: "reset-1" };
    await resetUserBalances(db, form);
    const second = await resetUserBalances(db, form);
    expect(second.replayed).toBe(true);
    expect((await getUserFinancials(db, admin, empty.user.id)).holdings.REAL).toEqual([]);
    await expect(resetUserBalances(db, { ...base(), actorId: userId })).rejects.toThrow(NotAdminError);
  });
});

describe("generateHistory", () => {
  it("posts the fixed script to the live account, backdated oldest first, and is idempotent", async () => {
    const now = new Date("2026-12-11T12:00:00Z");
    const { entries } = await generateHistory(db, { ...base(), now, idempotencyKey: "hist-1" });
    expect(entries).toBe(6);
    const history = await listUserHistory(db, admin, userId, "REAL");
    expect(history.rows).toHaveLength(6);
    expect(history.rows.map((r) => r.type)).toEqual(["TRADE_CLOSE", "WITHDRAWAL", "TRADE_CLOSE", "SWAP", "TRADE_CLOSE", "DEPOSIT"]);
    const dates = history.rows.map((r) => r.createdAt.getTime());
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
    expect(dates[0]).toBe(now.getTime());
    expect(dates[dates.length - 1]).toBe(now.getTime() - 25 * 86_400_000);
    expect((await getUserFinancials(db, admin, userId)).real.deposits).toBe("5000");
    const again = await generateHistory(db, { ...base(), now, idempotencyKey: "hist-1" });
    expect(again.entries).toBe(6);
    expect(await db.ledgerEntry.count({ where: { accountId: ids.REAL } })).toBe(6);
    expect(await db.auditLog.count({ where: { action: "history.generated" } })).toBe(2);
  });
});
