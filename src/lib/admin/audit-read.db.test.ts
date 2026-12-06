import { beforeEach, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/admin/audit-read";
import { NotAdminError } from "@/lib/ledger/errors";
import { writeAudit } from "@/lib/audit";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let admin: string;
let user: string;
beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  user = (await createUser()).user.id;
});

const log = (action: string, userId: string | null = user) =>
  writeAudit(db, { actorId: admin, action, targetType: "User", targetId: userId ?? "x", userId, meta: { n: action } });

describe("listAudit", () => {
  it("lists newest first with names, and filters by action, user, actor and date", async () => {
    await log("user.update");
    await log("user.suspend");
    await log("deposit_address.set", null);
    const all = await listAudit(db, admin);
    expect(all.total).toBe(3);
    expect(all.rows[0]).toMatchObject({ action: "deposit_address.set", actorName: "Test User", userName: null });
    expect((await listAudit(db, admin, { action: "user.suspend" })).rows).toHaveLength(1);
    expect((await listAudit(db, admin, { userId: user })).total).toBe(2);
    expect((await listAudit(db, admin, { actorId: user })).total).toBe(0);
    expect((await listAudit(db, admin, { from: new Date(Date.now() + 60_000) })).total).toBe(0);
    expect((await listAudit(db, admin, { to: new Date(Date.now() + 60_000) })).total).toBe(3);
  });

  it("pages 50 at a time and refuses non-admins", async () => {
    for (let i = 0; i < 55; i++) await log("user.update");
    const p1 = await listAudit(db, admin, { page: 1 });
    const p2 = await listAudit(db, admin, { page: 2 });
    expect([p1.rows.length, p2.rows.length, p1.pages]).toEqual([50, 5, 2]);
    await expect(listAudit(db, user)).rejects.toThrow(NotAdminError);
  });
});
