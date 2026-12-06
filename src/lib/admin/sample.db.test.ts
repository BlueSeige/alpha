import { beforeEach, describe, expect, it } from "vitest";
import { getUserFinancials } from "@/lib/admin/funding";
import { seedSampleUsers } from "@/lib/admin/sample";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
});

describe("seedSampleUsers", () => {
  it("creates ten flagged sample users with accounts, funds and one suspension", async () => {
    expect(await seedSampleUsers(db, admin)).toEqual({ created: 10, existing: 0 });
    const users = await db.user.findMany({ where: { isSample: true } });
    expect(users).toHaveLength(10);
    expect(users.every((u) => u.email.endsWith("@sample.invalid"))).toBe(true);
    expect(await db.tradingAccount.count({ where: { userId: { in: users.map((u) => u.id) } } })).toBe(20);
    expect(await db.user.count({ where: { suspendedAt: { not: null } } })).toBe(1);
    expect(await db.ledgerEntry.count()).toBeGreaterThan(10);
  });

  it("is safe to run twice: nothing is created or credited again, and real users are untouched", async () => {
    const real = (await createUser()).user.id;
    await seedSampleUsers(db, admin);
    const entries = await db.ledgerEntry.count();
    const audits = await db.auditLog.count();
    expect(await seedSampleUsers(db, admin)).toEqual({ created: 0, existing: 10 });
    expect(await db.ledgerEntry.count()).toBe(entries);
    expect(await db.auditLog.count()).toBe(audits);
    expect((await getUserFinancials(db, admin, real)).holdings.REAL).toEqual([]);
    expect(await db.user.count({ where: { isSample: false } })).toBe(2);
  });
});
