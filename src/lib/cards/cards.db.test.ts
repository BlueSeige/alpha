import { beforeEach, describe, expect, it } from "vitest";
import { adminSetCardFrozen, approveCard, cancelMyCard, declineCard, listCardQueue, myCard, pendingCardCount, requestCard, setMyCardFrozen } from "@/lib/cards";
import { CARD_VERIFY_FIRST } from "@/lib/cards/labels";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let admin: string;
let userId: string;
let n = 0;

const verify = (id = userId) => db.user.update({ where: { id }, data: { verificationStatus: "VERIFIED" } });
const request = (key = `c-${++n}`) => requestCard(db, { userId, idempotencyKey: key });
const status = async () => (await myCard(db, userId))?.status;

beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
  await verify();
});

describe("requestCard", () => {
  it("refuses an unverified user", async () => {
    await db.user.update({ where: { id: userId }, data: { verificationStatus: "UNVERIFIED" } });
    await expect(request()).rejects.toThrow(CARD_VERIFY_FIRST);
    expect(await db.card.count()).toBe(0);
  });

  it("creates a REQUESTED card with no number, audit row and uppercase holder", async () => {
    const { card, replayed } = await request();
    expect(replayed).toBe(false);
    expect(card).toMatchObject({ status: "REQUESTED", last4: null, expMonth: null, holderName: "TEST USER" });
    expect(await db.auditLog.count({ where: { action: "card.request", userId } })).toBe(1);
  });

  it("allows only one live card, even with two keys at once", async () => {
    await request();
    await expect(request()).rejects.toThrow();
    await resetDb();
    admin = (await createUser("ADMIN")).user.id;
    userId = (await createUser()).user.id;
    await verify();
    const results = await Promise.allSettled([request("a"), request("b")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.card.count()).toBe(1);
  });

  it("replays its own key and refuses another user's key", async () => {
    const first = await request("k1");
    const again = await request("k1");
    expect(again).toMatchObject({ replayed: true });
    expect(again.card.id).toBe(first.card.id);
    const other = (await createUser()).user.id;
    await verify(other);
    await expect(requestCard(db, { userId: other, idempotencyKey: "k1" })).rejects.toThrow(/different request/);
  });

  it("lets the user request again after a cancel", async () => {
    await request();
    await cancelMyCard(db, { userId });
    expect(await status()).toBe("CANCELLED");
    await request();
    expect(await status()).toBe("REQUESTED");
    expect(await db.card.count()).toBe(2);
  });
});

describe("approve and decline", () => {
  it("approve issues last4 and an expiry only, notifies and audits", async () => {
    const { card } = await request();
    await approveCard(db, { actorId: admin, cardId: card.id, now: new Date("2026-12-07T10:00:00Z") });
    const row = await db.card.findUniqueOrThrow({ where: { id: card.id } });
    expect(row).toMatchObject({ status: "ACTIVE", expMonth: 12, expYear: 2029, decidedBy: admin });
    expect(row.last4).toMatch(/^\d{4}$/);
    expect(Object.keys(row).some((key) => /pan|cvv|pin|number/i.test(key))).toBe(false);
    expect(await db.notification.count({ where: { userId, title: "Card approved" } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "card.approve" } })).toBe(1);
  });

  it("decline needs a reason, stores it and notifies", async () => {
    const { card } = await request();
    await expect(declineCard(db, { actorId: admin, cardId: card.id, reason: "  " })).rejects.toThrow();
    expect(await status()).toBe("REQUESTED");
    await declineCard(db, { actorId: admin, cardId: card.id, reason: "Not eligible" });
    expect(await myCard(db, userId)).toMatchObject({ status: "DECLINED", declineReason: "Not eligible" });
    expect(await db.notification.count({ where: { userId, title: "Card declined" } })).toBe(1);
  });

  it("a second decision loses: of approve and decline at once exactly one wins", async () => {
    const { card } = await request();
    const results = await Promise.allSettled([
      approveCard(db, { actorId: admin, cardId: card.id }),
      declineCard(db, { actorId: admin, cardId: card.id, reason: "No" }),
      approveCard(db, { actorId: admin, cardId: card.id }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.notification.count({ where: { userId } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: { in: ["card.approve", "card.decline"] } } })).toBe(1);
    await expect(approveCard(db, { actorId: admin, cardId: card.id })).rejects.toThrow(/already been decided/);
  });

  it("refuses a non-admin and an unknown card", async () => {
    const { card } = await request();
    await expect(approveCard(db, { actorId: userId, cardId: card.id })).rejects.toThrow();
    await expect(approveCard(db, { actorId: admin, cardId: "nope" })).rejects.toThrow(/Unknown card/);
    expect(await status()).toBe("REQUESTED");
  });
});

describe("freeze", () => {
  beforeEach(async () => {
    const { card } = await request();
    await approveCard(db, { actorId: admin, cardId: card.id });
  });

  it("the owner can freeze and unfreeze", async () => {
    await setMyCardFrozen(db, { userId, frozen: true });
    expect(await status()).toBe("FROZEN");
    await setMyCardFrozen(db, { userId, frozen: false });
    expect(await status()).toBe("ACTIVE");
    await expect(setMyCardFrozen(db, { userId, frozen: false })).rejects.toThrow(/not frozen/);
  });

  it("an admin freeze cannot be undone by the owner but can by an admin", async () => {
    const cardId = (await myCard(db, userId))!.id;
    await adminSetCardFrozen(db, { actorId: admin, cardId, frozen: true, reason: "Review" });
    expect(await myCard(db, userId)).toMatchObject({ status: "FROZEN", frozenByAdmin: true });
    await expect(setMyCardFrozen(db, { userId, frozen: false })).rejects.toThrow(/administrator froze/);
    expect(await status()).toBe("FROZEN");
    await adminSetCardFrozen(db, { actorId: admin, cardId, frozen: false, reason: "Cleared" });
    expect(await myCard(db, userId)).toMatchObject({ status: "ACTIVE", frozenByAdmin: false });
    expect(await db.notification.count({ where: { userId, title: { in: ["Card frozen", "Card unfrozen"] } } })).toBe(2);
    expect(await db.auditLog.count({ where: { action: { in: ["card.freeze", "card.unfreeze"] } } })).toBe(2);
  });

  it("admin freeze needs a reason and an active card", async () => {
    const cardId = (await myCard(db, userId))!.id;
    await expect(adminSetCardFrozen(db, { actorId: admin, cardId, frozen: true, reason: "" })).rejects.toThrow();
    await expect(adminSetCardFrozen(db, { actorId: admin, cardId, frozen: false, reason: "x" })).rejects.toThrow(/not frozen/);
  });
});

describe("queue", () => {
  it("lists pending, issued and closed rows and counts pending for admins only", async () => {
    const { card } = await request();
    expect(await pendingCardCount(db, admin)).toBe(1);
    expect((await listCardQueue(db, admin)).pending.map((row) => row.id)).toEqual([card.id]);
    await approveCard(db, { actorId: admin, cardId: card.id });
    const queue = await listCardQueue(db, admin);
    expect(queue.pending).toHaveLength(0);
    expect(queue.issued).toHaveLength(1);
    expect(await pendingCardCount(db, admin)).toBe(0);
    await expect(listCardQueue(db, userId)).rejects.toThrow();
    await expect(pendingCardCount(db, userId)).rejects.toThrow();
  });
});
