import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let userId: string;
beforeEach(async () => {
  await resetDb();
  userId = (await createUser()).user.id;
});

const restrict = (kind: "SUSPENDED" | "WITHDRAWALS_LOCKED" | "TRADING_LOCKED") =>
  db.userRestriction.create({ data: { userId, kind, reason: "r", createdBy: "admin-1" } });

describe("UserRestriction", () => {
  it("allows one active restriction of each kind per user", async () => {
    await restrict("SUSPENDED");
    await expect(restrict("SUSPENDED")).rejects.toThrow();
    await restrict("WITHDRAWALS_LOCKED");
    await restrict("TRADING_LOCKED");
  });

  it("allows a new restriction after the old one is lifted, and keeps the history", async () => {
    const first = await restrict("SUSPENDED");
    await db.userRestriction.update({ where: { id: first.id }, data: { liftedAt: new Date(), liftedBy: "admin-1" } });
    await restrict("SUSPENDED");
    expect(await db.userRestriction.count({ where: { userId, kind: "SUSPENDED" } })).toBe(2);
  });
});

describe("Notification and isSample", () => {
  it("defaults: not a pop-up, unread, not a sample user", async () => {
    const n = await db.notification.create({ data: { userId, title: "t", body: "b", createdBy: "admin-1" } });
    expect(n).toMatchObject({ popup: false, readAt: null, shownAt: null });
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).isSample).toBe(false);
  });
});
