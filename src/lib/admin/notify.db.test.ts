import { beforeEach, describe, expect, it } from "vitest";
import {
  listNotifications, markAllRead, markPopupShown, nextPopup, sendNotification, sendPasswordReset, sendUserEmail, unreadCount,
} from "@/lib/admin/notify";
import { NotAdminError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let admin: string;
let user: { id: string; email: string };
beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  user = (await createUser()).user;
});

describe("notifications", () => {
  it("creates, counts, lists newest first and marks read; hostile text is stored as plain text", async () => {
    await sendNotification(db, { actorId: admin, userId: user.id, title: "<b>Deposit</b>", body: "line1\nline2 <script>x</script>", popup: false });
    await sendNotification(db, { actorId: admin, userId: user.id, title: "Second", body: "b", popup: false });
    expect(await unreadCount(db, user.id)).toBe(2);
    const { rows } = await listNotifications(db, user.id);
    expect(rows.map((r) => r.title)).toEqual(["Second", "<b>Deposit</b>"]);
    await markAllRead(db, user.id);
    expect(await unreadCount(db, user.id)).toBe(0);
    expect((await listNotifications(db, user.id)).rows.every((r) => r.read)).toBe(true);
    expect(await db.auditLog.count({ where: { action: "notification.send" } })).toBe(2);
  });

  it("is per user: one user never sees or clears another's", async () => {
    const other = (await createUser()).user;
    await sendNotification(db, { actorId: admin, userId: user.id, title: "t", body: "b", popup: true });
    expect(await unreadCount(db, other.id)).toBe(0);
    expect(await nextPopup(db, other.id)).toBeNull();
    await markAllRead(db, other.id);
    expect(await unreadCount(db, user.id)).toBe(1);
  });

  it("a pop-up is offered once: after it is shown it does not come back", async () => {
    await sendNotification(db, { actorId: admin, userId: user.id, title: "Hello", body: "Make a deposit", popup: true });
    await sendNotification(db, { actorId: admin, userId: user.id, title: "Plain", body: "b", popup: false });
    const popup = await nextPopup(db, user.id);
    expect(popup).toMatchObject({ title: "Hello", body: "Make a deposit" });
    await markPopupShown(db, "someone-else", popup!.id);
    expect(await nextPopup(db, user.id)).not.toBeNull();
    await markPopupShown(db, user.id, popup!.id);
    expect(await nextPopup(db, user.id)).toBeNull();
  });

  it("validates lengths, requires an admin and an existing user, and writes nothing on failure", async () => {
    const ok = { actorId: admin, userId: user.id, title: "t", body: "b", popup: false };
    await expect(sendNotification(db, { ...ok, title: "" })).rejects.toThrow(ValidationError);
    await expect(sendNotification(db, { ...ok, title: "x".repeat(101) })).rejects.toThrow(ValidationError);
    await expect(sendNotification(db, { ...ok, body: "x".repeat(2001) })).rejects.toThrow(ValidationError);
    await expect(sendNotification(db, { ...ok, actorId: user.id })).rejects.toThrow(NotAdminError);
    await expect(sendNotification(db, { ...ok, userId: "nope" })).rejects.toThrow(NotFoundError);
    expect(await db.notification.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });
});

describe("sendUserEmail", () => {
  it("sends to the user's address and audits the subject only, never the body", async () => {
    const sent: { to: string; subject: string; text: string }[] = [];
    await sendUserEmail(db, { actorId: admin, userId: user.id, subject: "Your statement", body: "secret body" }, async (m) => void sent.push(m));
    expect(sent).toEqual([{ to: user.email, subject: "Your statement", text: "secret body" }]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "email.send" } });
    expect(JSON.stringify(audit.meta)).toContain("Your statement");
    expect(JSON.stringify(audit.meta)).not.toContain("secret body");
  });

  it("rejects header injection and bad lengths; a failed send throws and records nothing", async () => {
    const noop = async () => {};
    const base = { actorId: admin, userId: user.id, subject: "s", body: "b" };
    await expect(sendUserEmail(db, { ...base, subject: "hi\r\nBcc: evil@example.com" }, noop)).rejects.toThrow(ValidationError);
    await expect(sendUserEmail(db, { ...base, subject: "x".repeat(151) }, noop)).rejects.toThrow(ValidationError);
    await expect(sendUserEmail(db, { ...base, body: "" }, noop)).rejects.toThrow(ValidationError);
    await expect(sendUserEmail(db, { ...base, body: "x".repeat(10_001) }, noop)).rejects.toThrow(ValidationError);
    await expect(sendUserEmail(db, base, async () => { throw new Error("smtp down"); })).rejects.toThrow(/Could not send the email/);
    await expect(sendUserEmail(db, { ...base, actorId: user.id }, noop)).rejects.toThrow(NotAdminError);
    expect(await db.auditLog.count()).toBe(0);
  });
});

describe("sendPasswordReset", () => {
  it("asks the auth system to email a reset link for that user and audits it", async () => {
    const asked: string[] = [];
    await sendPasswordReset(db, { actorId: admin, userId: user.id }, async (email) => void asked.push(email));
    expect(asked).toEqual([user.email]);
    expect(await db.auditLog.count({ where: { action: "user.reset_password_sent" } })).toBe(1);
    await expect(sendPasswordReset(db, { actorId: user.id, userId: user.id }, async () => {})).rejects.toThrow(NotAdminError);
  });
});

describe("sendPasswordReset protects accounts that must not be taken over", () => {
  it("refuses another administrator and a sample user without asking the auth system", async () => {
    const otherAdmin = (await createUser("ADMIN")).user;
    const sample = (await createUser()).user;
    await db.user.update({ where: { id: sample.id }, data: { isSample: true } });
    const asked: string[] = [];
    const request = async (email: string) => void asked.push(email);
    await expect(sendPasswordReset(db, { actorId: admin, userId: otherAdmin.id }, request)).rejects.toThrow(/Administrator/);
    await expect(sendPasswordReset(db, { actorId: admin, userId: sample.id }, request)).rejects.toThrow(/sample/i);
    expect(asked).toEqual([]);
    expect(await db.auditLog.count()).toBe(0);
  });
});
