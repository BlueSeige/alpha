import { beforeEach, describe, expect, it } from "vitest";
import { recordViewStart } from "@/lib/admin/view-as";
import { NotAdminError, NotFoundError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let admin: string;
let user: string;
beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  user = (await createUser()).user.id;
});

describe("recordViewStart", () => {
  it("audits the first view, not repeats within 30 minutes, but another user and a later sitting", async () => {
    const other = (await createUser()).user.id;
    await recordViewStart(db, admin, user);
    await recordViewStart(db, admin, user);
    expect(await db.auditLog.count({ where: { action: "view_as_user.start" } })).toBe(1);
    await recordViewStart(db, admin, other);
    expect(await db.auditLog.count({ where: { action: "view_as_user.start" } })).toBe(2);
    await recordViewStart(db, admin, user, new Date(Date.now() + 31 * 60_000));
    expect(await db.auditLog.count({ where: { action: "view_as_user.start", userId: user } })).toBe(2);
  });

  it("refuses non-admins and unknown users and writes nothing", async () => {
    await expect(recordViewStart(db, user, user)).rejects.toThrow(NotAdminError);
    await expect(recordViewStart(db, admin, "nope")).rejects.toThrow(NotFoundError);
    expect(await db.auditLog.count()).toBe(0);
  });
});
