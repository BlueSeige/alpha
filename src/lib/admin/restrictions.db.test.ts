import { beforeEach, describe, expect, it } from "vitest";
import { RestrictedError } from "@/lib/admin/errors";
import {
  assertCanTrade, assertCanWithdraw, getActiveRestrictions, liftRestriction, restrictUser, suspensionMessage,
} from "@/lib/admin/restrictions";
import { NotAdminError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";
import { randomUUID } from "node:crypto";

let admin: string;
let userId: string;
beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
});

describe("suspension", () => {
  it("creates the restriction, sets suspendedAt, deletes every session and audits, in one go", async () => {
    await db.session.createMany({
      data: [1, 2].map((i) => ({ id: randomUUID(), token: `t${i}`, userId, expiresAt: new Date(Date.now() + 1e6) })),
    });
    await restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "chargeback" });
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.suspendedAt).toBeInstanceOf(Date);
    expect(await db.session.count({ where: { userId } })).toBe(0);
    expect(await suspensionMessage(db, userId)).toBe("Your account is suspended: chargeback. Contact support.");
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "user.suspend" } })).meta).toMatchObject({ reason: "chargeback" });
  });

  it("lifts, clears suspendedAt, keeps the history and audits the reason", async () => {
    await restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "chargeback" });
    await liftRestriction(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "resolved" });
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).suspendedAt).toBeNull();
    expect(await suspensionMessage(db, userId)).toBeNull();
    const row = await db.userRestriction.findFirstOrThrow({ where: { userId } });
    expect(row).toMatchObject({ liftedBy: admin });
    expect(row.liftedAt).toBeInstanceOf(Date);
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "user.unsuspend" } })).meta).toMatchObject({ reason: "resolved" });
  });

  it("a second suspension of the same user is refused, even when submitted at the same time", async () => {
    const results = await Promise.allSettled([
      restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "a" }),
      restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "b" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(ValidationError);
    expect(await db.userRestriction.count({ where: { userId } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "user.suspend" } })).toBe(1);
  });
});

describe("locks and enforcement points", () => {
  it("withdrawal lock blocks withdrawing only, trading lock blocks trading only, suspension blocks both", async () => {
    await restrictUser(db, { actorId: admin, userId, kind: "WITHDRAWALS_LOCKED", reason: "review" });
    await expect(assertCanWithdraw(db, userId)).rejects.toThrow(RestrictedError);
    await expect(assertCanTrade(db, userId)).resolves.toBeUndefined();
    await liftRestriction(db, { actorId: admin, userId, kind: "WITHDRAWALS_LOCKED", reason: "ok" });
    await restrictUser(db, { actorId: admin, userId, kind: "TRADING_LOCKED", reason: "review" });
    await expect(assertCanTrade(db, userId)).rejects.toThrow(/Trading is locked: review/);
    await expect(assertCanWithdraw(db, userId)).resolves.toBeUndefined();
    await restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "fraud" });
    await expect(assertCanWithdraw(db, userId)).rejects.toThrow(/suspended: fraud/);
    await expect(assertCanTrade(db, userId)).rejects.toThrow(/suspended: fraud/);
    expect((await getActiveRestrictions(db, userId)).map((r) => r.kind).sort()).toEqual(["SUSPENDED", "TRADING_LOCKED"]);
  });
});

describe("protection and validation", () => {
  it("refuses to restrict an admin, or the acting admin, and writes nothing", async () => {
    const otherAdmin = (await createUser("ADMIN")).user.id;
    await expect(restrictUser(db, { actorId: admin, userId: otherAdmin, kind: "SUSPENDED", reason: "x" })).rejects.toThrow(/Administrators cannot be restricted/);
    await expect(restrictUser(db, { actorId: admin, userId: admin, kind: "TRADING_LOCKED", reason: "x" })).rejects.toThrow(ValidationError);
    expect(await db.userRestriction.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("requires a reason, a known user and an admin actor; lifting needs an active restriction", async () => {
    await expect(restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "  " })).rejects.toThrow(ValidationError);
    await expect(restrictUser(db, { actorId: admin, userId: "nope", kind: "SUSPENDED", reason: "x" })).rejects.toThrow(NotFoundError);
    await expect(restrictUser(db, { actorId: userId, userId, kind: "SUSPENDED", reason: "x" })).rejects.toThrow(NotAdminError);
    await expect(liftRestriction(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "x" })).rejects.toThrow(/No active/);
    expect(await db.auditLog.count()).toBe(0);
  });
});
