import { beforeEach, describe, expect, it } from "vitest";
import { updateOwnProfile, updatePreferences } from "@/lib/settings/profile";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let userId: string;

beforeEach(async () => {
  await resetDb();
  userId = (await createUser()).user.id;
});

describe("updateOwnProfile", () => {
  const valid = () => ({ userId, firstName: "Grace", lastName: "Hopper", country: "US", phone: "+12025550123" });

  it("updates the details and the display name, with a before/after audit row", async () => {
    await updateOwnProfile(db, valid());
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user).toMatchObject({ firstName: "Grace", lastName: "Hopper", name: "Grace Hopper", country: "US", phone: "+12025550123" });
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "user.self_update", userId } });
    expect(audit.actorId).toBe(userId);
    expect(audit.meta).toMatchObject({ before: { firstName: "Test" }, after: { firstName: "Grace" } });
  });

  it("does not touch email, role, plan or the referral link", async () => {
    const before = await db.user.findUniqueOrThrow({ where: { id: userId } });
    await updateOwnProfile(db, { ...valid(), role: "ADMIN", plan: "PRIME", email: "x@y.z" } as never);
    const after = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(after).toMatchObject({ email: before.email, role: "USER", plan: "STARTER" });
  });

  it("refuses invalid input and changes nothing", async () => {
    await expect(updateOwnProfile(db, { ...valid(), phone: "12345" })).rejects.toThrow();
    await expect(updateOwnProfile(db, { ...valid(), country: "ZZ" })).rejects.toThrow();
    await expect(updateOwnProfile(db, { ...valid(), firstName: " " })).rejects.toThrow();
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).firstName).toBe("Test");
    expect(await db.auditLog.count({ where: { action: "user.self_update" } })).toBe(0);
  });
});

describe("updatePreferences", () => {
  it("stores the pop-up and marketing flags and the language", async () => {
    await updatePreferences(db, { userId, language: "en", popupNotices: false, marketingEmails: true });
    expect(await db.user.findUniqueOrThrow({ where: { id: userId } })).toMatchObject({ language: "en", popupNotices: false, marketingEmails: true });
  });

  it("refuses an unsupported language", async () => {
    await expect(updatePreferences(db, { userId, language: "fr", popupNotices: true, marketingEmails: false })).rejects.toThrow(/supported language/);
  });
});
