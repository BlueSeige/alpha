import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ensureTradingAccounts, getAccountId, provisionAccountsSafely } from "@/lib/accounts";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { assertAdmin } from "@/lib/ledger/guard";
import { NotAdminError, NotFoundError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

beforeEach(resetDb);

describe("trading accounts", () => {
  it("creates one DEMO and one REAL account, idempotently and under concurrency", async () => {
    const { user } = await createUser();
    await db.tradingAccount.deleteMany({ where: { userId: user.id } });

    const results = await Promise.all(Array.from({ length: 5 }, () => ensureTradingAccounts(db, user.id)));

    expect(await db.tradingAccount.count({ where: { userId: user.id } })).toBe(2);
    expect(new Set(results.map((r) => r.REAL)).size).toBe(1);
    expect(results[0].DEMO).not.toBe(results[0].REAL);
  });

  it("getAccountId finds an account and throws NotFoundError otherwise", async () => {
    const { user, accountIds } = await createUser();
    expect(await getAccountId(db, user.id, "REAL")).toBe(accountIds.REAL);
    await expect(getAccountId(db, randomUUID(), "REAL")).rejects.toThrow(NotFoundError);
  });

  it("provisionAccountsSafely never throws", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(provisionAccountsSafely(db, "no-such-user")).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("guards, audit and catalog", () => {
  it("assertAdmin accepts only existing admins", async () => {
    const { user: admin } = await createUser("ADMIN");
    const { user: normal } = await createUser("USER");
    await expect(assertAdmin(db, admin.id)).resolves.toBeUndefined();
    await expect(assertAdmin(db, normal.id)).rejects.toThrow(NotAdminError);
    await expect(assertAdmin(db, randomUUID())).rejects.toThrow(NotAdminError);
  });

  it("writeAudit stores the row", async () => {
    await writeAudit(db, { actorId: "a", action: "balance.credit", targetType: "TradingAccount", targetId: "t", userId: "u", meta: { amount: "5" } });
    const rows = await db.auditLog.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorId: "a", action: "balance.credit", userId: "u", meta: { amount: "5" } });
  });

  it("getAsset finds by symbol or throws NotFoundError", async () => {
    await seedTestAssets();
    expect((await getAsset(db, "BTC")).scale).toBe(8);
    await expect(getAsset(db, "NOPE")).rejects.toThrow(NotFoundError);
  });
});
