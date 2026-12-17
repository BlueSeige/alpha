import { beforeEach, describe, expect, it } from "vitest";
import { adminReply, getThread, listThreads, myThreads, openThreadCount, requireBody, sendUserMessage, setThreadStatus } from "@/lib/support";
import { NotAdminError, ValidationError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1000);
let admin: string;
let userId: string;

beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
});

describe("requireBody", () => {
  it("trims the message and refuses empty or overlong ones", () => {
    expect(requireBody("  hello  ")).toBe("hello");
    expect(() => requireBody("   ")).toThrow(ValidationError);
    expect(() => requireBody("x".repeat(2001))).toThrow(/too long/i);
    expect(requireBody("x".repeat(2000))).toHaveLength(2000);
  });
});

describe("sendUserMessage", () => {
  it("opens one thread on the first message and reuses it while it stays open", async () => {
    const first = await sendUserMessage(db, { userId, body: "Hello", now: at(0) });
    expect(first.isNewThread).toBe(true);
    const second = await sendUserMessage(db, { userId, body: "Still here", now: at(60) });
    expect(second).toEqual({ threadId: first.threadId, isNewThread: false });
    const thread = await db.supportThread.findUniqueOrThrow({ where: { id: first.threadId }, include: { messages: true } });
    expect(thread.messages.map((m) => m.body)).toEqual(["Hello", "Still here"]);
    expect(thread.messages.every((m) => !m.fromAdmin)).toBe(true);
    expect(thread.updatedAt).toEqual(at(60));
  });

  it("a closed thread makes the next message start a fresh one", async () => {
    const first = await sendUserMessage(db, { userId, body: "Old", now: at(0) });
    await setThreadStatus(db, { actorId: admin, threadId: first.threadId, status: "CLOSED" });
    const fresh = await sendUserMessage(db, { userId, body: "New", now: at(60) });
    expect(fresh.isNewThread).toBe(true);
    expect(fresh.threadId).not.toBe(first.threadId);
  });
});

describe("adminReply", () => {
  it("appends an admin message and bumps the thread, and refuses non-admins and unknown threads", async () => {
    const { threadId } = await sendUserMessage(db, { userId, body: "Question", now: at(0) });
    await expect(adminReply(db, { actorId: userId, threadId, body: "No" })).rejects.toThrow(NotAdminError);
    await expect(adminReply(db, { actorId: admin, threadId: "nope", body: "No" })).rejects.toThrow(ValidationError);
    await adminReply(db, { actorId: admin, threadId, body: "Answer", now: at(60) });
    const thread = await db.supportThread.findUniqueOrThrow({ where: { id: threadId }, include: { messages: true } });
    expect(thread.messages.map((m) => [m.fromAdmin, m.body])).toEqual([[false, "Question"], [true, "Answer"]]);
    expect(thread.updatedAt).toEqual(at(60));
  });
});

describe("setThreadStatus", () => {
  it("toggles between open and closed, and refuses anything else", async () => {
    const { threadId } = await sendUserMessage(db, { userId, body: "Q", now: at(0) });
    expect(await setThreadStatus(db, { actorId: admin, threadId, status: "CLOSED" })).toEqual({ status: "CLOSED" });
    expect((await db.supportThread.findUniqueOrThrow({ where: { id: threadId } })).status).toBe("CLOSED");
    expect(await setThreadStatus(db, { actorId: admin, threadId, status: "OPEN" })).toEqual({ status: "OPEN" });
    await expect(setThreadStatus(db, { actorId: admin, threadId, status: "BOGUS" as never })).rejects.toThrow(ValidationError);
    await expect(setThreadStatus(db, { actorId: userId, threadId, status: "CLOSED" })).rejects.toThrow(NotAdminError);
    await expect(setThreadStatus(db, { actorId: admin, threadId: "nope", status: "OPEN" })).rejects.toThrow(ValidationError);
  });
});

describe("listing", () => {
  it("lists the admin inbox newest first with needsReply, the user's own threads, and counts open ones needing a reply", async () => {
    const other = await createUser();
    const old = await sendUserMessage(db, { userId, body: "First", now: at(0) });
    await setThreadStatus(db, { actorId: admin, threadId: old.threadId, status: "CLOSED", now: at(30) });
    const recent = await sendUserMessage(db, { userId: other.user.id, body: "Second", now: at(60) });

    const inbox = await listThreads(db, admin);
    expect(inbox.map((t) => t.id)).toEqual([recent.threadId, old.threadId]);
    expect(inbox[0]).toMatchObject({ status: "OPEN", needsReply: true, user: { id: other.user.id } });
    expect(inbox[0].messages).toHaveLength(1);
    expect(inbox[1].needsReply).toBe(false);

    await adminReply(db, { actorId: admin, threadId: recent.threadId, body: "Reply", now: at(120) });
    expect((await listThreads(db, admin))[0].needsReply).toBe(false);
    expect(await openThreadCount(db, admin)).toBe(0);

    expect(await myThreads(db, userId)).toHaveLength(1);
    expect(await myThreads(db, other.user.id)).toHaveLength(1);
    await expect(listThreads(db, userId)).rejects.toThrow(NotAdminError);

    await expect(getThread(db, admin, recent.threadId)).resolves.toMatchObject({ id: recent.threadId });
    await expect(getThread(db, admin, "nope")).rejects.toThrow(ValidationError);
  });
});