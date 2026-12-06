import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit } from "@/lib/ledger/admin";
import { NotAdminError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { changeEmail, getUserDetail, listUsers, setVerification, updateProfile } from "@/lib/admin/users";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";
import { randomUUID } from "node:crypto";

let admin: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
});

async function named(firstName: string, lastName: string, email: string, extra: Record<string, unknown> = {}) {
  const id = randomUUID();
  await db.user.create({
    data: { id, name: `${firstName} ${lastName}`, email, firstName, lastName, country: "GB", phone: "+442071234567", ...extra },
  });
  return id;
}

describe("listUsers", () => {
  it("searches name and email case-insensitively and treats % and _ literally", async () => {
    await named("Ada", "Lovelace", "ada@example.com");
    await named("Grace", "Hopper", "grace@example.com");
    expect((await listUsers(db, admin, { search: "LOVE" })).rows.map((r) => r.email)).toEqual(["ada@example.com"]);
    expect((await listUsers(db, admin, { search: "grace@" })).total).toBe(1);
    expect((await listUsers(db, admin, { search: "%" })).total).toBe(0);
    expect((await listUsers(db, admin, { search: "_" })).total).toBe(0);
  });

  it("filters by verification, role, sample and restriction", async () => {
    const a = await named("A", "One", "a@example.com", { verificationStatus: "VERIFIED" });
    await named("B", "Two", "b@example.com", { isSample: true });
    await db.userRestriction.create({ data: { userId: a, kind: "WITHDRAWALS_LOCKED", reason: "r", createdBy: admin } });
    expect((await listUsers(db, admin, { verification: "VERIFIED" })).rows.map((r) => r.id)).toEqual([a]);
    expect((await listUsers(db, admin, { role: "ADMIN" })).total).toBe(1);
    expect((await listUsers(db, admin, { sample: true })).total).toBe(1);
    const locked = await listUsers(db, admin, { status: "WITHDRAWALS_LOCKED" });
    expect(locked.rows).toHaveLength(1);
    expect(locked.rows[0]).toMatchObject({ id: a, withdrawalsLocked: true, suspended: false });
  });

  it("pages newest first with a stable order and reports totals", async () => {
    for (let i = 0; i < 5; i++) await named("U", String(i), `u${i}@paging.test`, { createdAt: new Date(2026, 0, i + 1) });
    const first = await listUsers(db, admin, { search: "@paging.test", pageSize: 2, page: 1 });
    const third = await listUsers(db, admin, { search: "@paging.test", pageSize: 2, page: 3 });
    expect(first.pages).toBe(3);
    expect(first.rows.map((r) => r.email)).toEqual(["u4@paging.test", "u3@paging.test"]);
    expect(third.rows.map((r) => r.email)).toEqual(["u0@paging.test"]);
    expect((await listUsers(db, admin, { pageSize: 9999 })).rows.length).toBeLessThanOrEqual(100);
  });

  it("shows the REAL account value in USD from one grouped query", async () => {
    const { user, accountIds } = await createUser();
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "BTC", amount: "0.1", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "USD", amount: "10", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: accountIds.DEMO, symbol: "USD", amount: "999", reason: "x" });
    const row = (await listUsers(db, admin, { search: user.email })).rows[0];
    expect(row.realValueUsd).toBe("4510");
    expect((await listUsers(db, admin, { search: "nobody" })).rows).toEqual([]);
  });

  it("refuses non-admins", async () => {
    const { user } = await createUser();
    await expect(listUsers(db, user.id)).rejects.toThrow(NotAdminError);
  });
});

describe("getUserDetail", () => {
  it("returns the profile with active restrictions only, and NotFound for unknown ids", async () => {
    const { user } = await createUser();
    const lifted = await db.userRestriction.create({ data: { userId: user.id, kind: "TRADING_LOCKED", reason: "old", createdBy: admin, liftedAt: new Date() } });
    await db.userRestriction.create({ data: { userId: user.id, kind: "SUSPENDED", reason: "chargeback", createdBy: admin } });
    const detail = await getUserDetail(db, admin, user.id);
    expect(lifted.id).toBeTruthy();
    expect(detail.restrictions).toEqual([expect.objectContaining({ kind: "SUSPENDED", reason: "chargeback" })]);
    await expect(getUserDetail(db, admin, "nope")).rejects.toThrow(NotFoundError);
  });
});

describe("updateProfile", () => {
  it("updates name, country and phone and audits before and after", async () => {
    const { user } = await createUser();
    await updateProfile(db, { actorId: admin, userId: user.id, firstName: "Ada", lastName: "Byron", country: "FR", phone: "+33142685300" });
    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after).toMatchObject({ firstName: "Ada", lastName: "Byron", name: "Ada Byron", country: "FR", phone: "+33142685300" });
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "user.update" } });
    expect(audit).toMatchObject({ actorId: admin, userId: user.id });
    expect(audit.meta).toMatchObject({ before: { firstName: "Test" }, after: { firstName: "Ada" } });
  });

  it("rejects invalid values and hostile lengths and writes nothing", async () => {
    const { user } = await createUser();
    const base = { actorId: admin, userId: user.id, firstName: "A", lastName: "B", country: "GB", phone: "+442071234567" };
    await expect(updateProfile(db, { ...base, firstName: "" })).rejects.toThrow(ValidationError);
    await expect(updateProfile(db, { ...base, lastName: "x".repeat(61) })).rejects.toThrow(ValidationError);
    await expect(updateProfile(db, { ...base, country: "ZZ" })).rejects.toThrow(ValidationError);
    await expect(updateProfile(db, { ...base, phone: "07700900123" })).rejects.toThrow(ValidationError);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("refuses non-admins and unknown users", async () => {
    const { user } = await createUser();
    const base = { userId: user.id, firstName: "A", lastName: "B", country: "GB", phone: "+442071234567" };
    await expect(updateProfile(db, { ...base, actorId: user.id })).rejects.toThrow(NotAdminError);
    await expect(updateProfile(db, { ...base, actorId: admin, userId: "nope" })).rejects.toThrow(NotFoundError);
    expect(await db.auditLog.count()).toBe(0);
  });
});

describe("setVerification", () => {
  it("sets the status with a required reason and audits it", async () => {
    const { user } = await createUser();
    await setVerification(db, { actorId: admin, userId: user.id, status: "VERIFIED", reason: "documents checked" });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).verificationStatus).toBe("VERIFIED");
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "user.verification_set" } })).meta).toMatchObject({ from: "UNVERIFIED", to: "VERIFIED", reason: "documents checked" });
    await expect(setVerification(db, { actorId: admin, userId: user.id, status: "PENDING", reason: " " })).rejects.toThrow(ValidationError);
    await expect(setVerification(db, { actorId: admin, userId: user.id, status: "BOGUS" as never, reason: "x" })).rejects.toThrow(ValidationError);
  });
});

describe("changeEmail", () => {
  it("changes the email, audits it and notifies the old and the new address", async () => {
    const { user } = await createUser();
    const sent: { to: string }[] = [];
    await changeEmail(db, { actorId: admin, userId: user.id, email: "  New.Address@Example.com " }, async (mail) => void sent.push(mail));
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe("new.address@example.com");
    expect(sent.map((m) => m.to).sort()).toEqual([user.email, "new.address@example.com"].sort());
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "user.email_change" } })).meta).toMatchObject({ from: user.email, to: "new.address@example.com" });
  });

  it("refuses a duplicate, an invalid address and an unchanged address, and a failed notice does not undo the change", async () => {
    const { user } = await createUser();
    const other = await createUser();
    await expect(changeEmail(db, { actorId: admin, userId: user.id, email: other.user.email }, async () => {})).rejects.toThrow(/already in use/);
    await expect(changeEmail(db, { actorId: admin, userId: user.id, email: "not-an-email" }, async () => {})).rejects.toThrow(ValidationError);
    await expect(changeEmail(db, { actorId: admin, userId: user.id, email: user.email }, async () => {})).rejects.toThrow(ValidationError);
    await changeEmail(db, { actorId: admin, userId: user.id, email: "ok@example.com" }, async () => {
      throw new Error("smtp down");
    });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe("ok@example.com");
  });
});

describe("changeEmail protects accounts that must not be taken over", () => {
  it("refuses another administrator and a sample user, and changes nothing", async () => {
    const otherAdmin = (await createUser("ADMIN")).user;
    const sample = await named("Sam", "Ple", "sample.sam@sample.invalid", { isSample: true });
    await expect(changeEmail(db, { actorId: admin, userId: otherAdmin.id, email: "mine@example.com" }, async () => {})).rejects.toThrow(/Administrator/);
    await expect(changeEmail(db, { actorId: admin, userId: sample, email: "real@example.com" }, async () => {})).rejects.toThrow(/sample/i);
    expect((await db.user.findUniqueOrThrow({ where: { id: otherAdmin.id } })).email).toBe(otherAdmin.email);
    expect((await db.user.findUniqueOrThrow({ where: { id: sample } })).email).toBe("sample.sam@sample.invalid");
    expect(await db.auditLog.count()).toBe(0);
  });
});
