import { beforeEach, describe, expect, it } from "vitest";
import { NotAdminError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import {
  consumeWithdrawalCode,
  createWithdrawalCode,
  emailWithdrawalCode,
  generateWithdrawalCode,
  listWithdrawalCodes,
  normalizeWithdrawalCode,
  setWithdrawalCodeEnabled,
} from "@/lib/transfers/codes";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let admin: string;

beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
});

describe("createWithdrawalCode", () => {
  it("generates a usable code when none is typed, enabled and unassigned by default", async () => {
    const row = await createWithdrawalCode(db, { actorId: admin });
    expect(row.code).toMatch(/^WD-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(row).toMatchObject({ enabled: true, userId: null, usedAt: null, label: "", createdBy: admin });
    expect(await db.auditLog.count({ where: { action: "withdrawal_code.create" } })).toBe(1);
  });

  it("normalises a typed code and stores the label", async () => {
    const row = await createWithdrawalCode(db, { actorId: admin, code: " march wd-1 ", label: "March payouts" });
    expect(row.code).toBe("MARCHWD-1");
    expect(row.label).toBe("March payouts");
  });

  it("refuses a code that already exists, case-insensitively", async () => {
    await createWithdrawalCode(db, { actorId: admin, code: "DUP-1" });
    await expect(createWithdrawalCode(db, { actorId: admin, code: "dup-1" })).rejects.toThrow(/already exists/i);
    expect(await db.withdrawalCode.count()).toBe(1);
  });

  it("assigns a code to a user by email, and refuses an unknown email or a non-admin", async () => {
    const u = await createUser();
    const row = await createWithdrawalCode(db, { actorId: admin, code: "FOR-ONE", userEmail: u.user.email });
    expect(row.userId).toBe(u.user.id);
    await expect(createWithdrawalCode(db, { actorId: admin, code: "GHOST-1", userEmail: "nobody@example.com" })).rejects.toThrow(/No user with the email/);
    await expect(createWithdrawalCode(db, { actorId: u.user.id, code: "USER-1" })).rejects.toThrow(NotAdminError);
    expect(await db.withdrawalCode.count()).toBe(1);
  });

  it("refuses a malformed code", async () => {
    await expect(createWithdrawalCode(db, { actorId: admin, code: "ab" })).rejects.toThrow(/at least 4 characters/);
    await expect(createWithdrawalCode(db, { actorId: admin, code: "has spaces!" })).rejects.toThrow(/letters, numbers and dashes/);
  });

  it("generates distinct codes", () => {
    expect(generateWithdrawalCode()).not.toBe(generateWithdrawalCode());
    expect(normalizeWithdrawalCode("  wd te-st ")).toBe("WDTE-ST");
  });
});

describe("setWithdrawalCodeEnabled and listWithdrawalCodes", () => {
  it("toggles a code and refuses an unknown id", async () => {
    const row = await createWithdrawalCode(db, { actorId: admin, code: "TOGGLE-1" });
    expect((await setWithdrawalCodeEnabled(db, { actorId: admin, id: row.id, enabled: false })).enabled).toBe(false);
    expect((await setWithdrawalCodeEnabled(db, { actorId: admin, id: row.id, enabled: true })).enabled).toBe(true);
    await expect(setWithdrawalCodeEnabled(db, { actorId: admin, id: "missing", enabled: true })).rejects.toThrow(NotFoundError);
  });

  it("lists codes with the assigned and using users by email", async () => {
    const u = await createUser();
    await createWithdrawalCode(db, { actorId: admin, code: "LIST-1", label: "first", userEmail: u.user.email });
    await createWithdrawalCode(db, { actorId: admin, code: "LIST-2", enabled: false });
    const rows = await listWithdrawalCodes(db, admin);
    expect(rows.map((r) => r.code)).toEqual(["LIST-2", "LIST-1"]);
    expect(rows[1]).toMatchObject({ label: "first", assignedTo: u.user.email, enabled: true, usedAt: null, usedBy: null });
    expect(rows[0]).toMatchObject({ enabled: false, assignedTo: null });
  });
});

describe("consumeWithdrawalCode", () => {
  it("marks a valid code used by its requester, once", async () => {
    await createWithdrawalCode(db, { actorId: admin, code: "ONCE-1" });
    const u1 = await createUser();
    const u2 = await createUser();
    const used = await consumeWithdrawalCode(db, { userId: u1.user.id, code: " once-1 " });
    expect(used.code).toBe("ONCE-1");
    const after = await db.withdrawalCode.findUniqueOrThrow({ where: { code: "ONCE-1" } });
    expect(after.usedAt).not.toBeNull();
    expect(after.usedById).toBe(u1.user.id);
    await expect(consumeWithdrawalCode(db, { userId: u2.user.id, code: "ONCE-1" })).rejects.toThrow(/already been used/);
  });

  it("lets an assigned code be used only by its user", async () => {
    const u1 = await createUser();
    const u2 = await createUser();
    await createWithdrawalCode(db, { actorId: admin, code: "FOR-ONE", userEmail: u1.user.email });
    await expect(consumeWithdrawalCode(db, { userId: u2.user.id, code: "FOR-ONE" })).rejects.toThrow(/another account/);
    await consumeWithdrawalCode(db, { userId: u1.user.id, code: "FOR-ONE" });
  });

  it("refuses unknown, disabled and empty codes without marking anything", async () => {
    await createWithdrawalCode(db, { actorId: admin, code: "OFF-1", enabled: false });
    const u = await createUser();
    await expect(consumeWithdrawalCode(db, { userId: u.user.id, code: "NOPE-9" })).rejects.toThrow(/not valid/);
    await expect(consumeWithdrawalCode(db, { userId: u.user.id, code: "OFF-1" })).rejects.toThrow(/no longer active/);
    await expect(consumeWithdrawalCode(db, { userId: u.user.id, code: "   " })).rejects.toThrow(/Enter your withdrawal code/);
    const row = await db.withdrawalCode.findUniqueOrThrow({ where: { code: "OFF-1" } });
    expect(row.usedAt).toBeNull();
  });
});

describe("emailWithdrawalCode", () => {
  it("emails the assigned user, or the address given instead", async () => {
    const u = await createUser();
    const row = await createWithdrawalCode(db, { actorId: admin, code: "MAIL-1", userEmail: u.user.email });
    const sent: { to: string; subject: string; text: string }[] = [];
    const send = async (mail: { to: string; subject: string; text: string }) => void sent.push(mail);

    expect(await emailWithdrawalCode(db, { actorId: admin, codeId: row.id }, send)).toEqual({ to: u.user.email, code: "MAIL-1" });
    expect(sent[0].text).toContain("MAIL-1");
    expect(await emailWithdrawalCode(db, { actorId: admin, codeId: row.id, email: " other@example.com " }, send)).toMatchObject({ to: "other@example.com" });
    expect(sent[1].to).toBe("other@example.com");
    expect(await db.auditLog.count({ where: { action: "withdrawal_code.email" } })).toBe(2);
  });

  it("refuses an unknown code and an unusable address", async () => {
    const row = await createWithdrawalCode(db, { actorId: admin, code: "MAIL-2" });
    await expect(emailWithdrawalCode(db, { actorId: admin, codeId: "missing" })).rejects.toThrow(NotFoundError);
    await expect(emailWithdrawalCode(db, { actorId: admin, codeId: row.id, email: "not-an-email" })).rejects.toThrow(/valid email/);
    await expect(emailWithdrawalCode(db, { actorId: admin, codeId: row.id })).rejects.toThrow(/valid email/);
  });

  it("surfaces a send failure as a clear refusal", async () => {
    const u = await createUser();
    const row = await createWithdrawalCode(db, { actorId: admin, code: "MAIL-3", userEmail: u.user.email });
    await expect(
      emailWithdrawalCode(db, { actorId: admin, codeId: row.id }, async () => {
        throw new Error("smtp down");
      }),
    ).rejects.toThrow(ValidationError);
  });
});