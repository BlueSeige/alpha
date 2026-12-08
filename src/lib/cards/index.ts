import { randomInt } from "node:crypto";
import { Prisma, type Card, type PrismaClient } from "@/generated/prisma/client";
import type { CardStatus } from "@/generated/prisma/enums";
import { writeAudit } from "@/lib/audit";
import { CARD_VERIFY_FIRST } from "@/lib/cards/labels";
import { requireReason } from "@/lib/ledger/admin";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";
import { requireKey } from "@/lib/transfers/request";

type Tx = Prisma.TransactionClient;
const TX = { maxWait: 10_000, timeout: 20_000 };
const OPEN: CardStatus[] = ["REQUESTED", "ACTIVE", "FROZEN"];
const VALID_YEARS = 3;
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** A key replays only its own user's request. */
async function findReplay(db: Db, userId: string, key: string): Promise<Card | null> {
  const existing = await db.card.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId) throw new ValidationError("This request key was already used for a different request");
  return existing;
}

/** Four random digits and an expiry three years ahead. No number, CVV or PIN is generated, stored or shown. */
function issue(now: Date): { last4: string; expMonth: number; expYear: number } {
  return { last4: String(randomInt(0, 10_000)).padStart(4, "0"), expMonth: now.getUTCMonth() + 1, expYear: now.getUTCFullYear() + VALID_YEARS };
}

export type MyCard = {
  id: string;
  status: CardStatus;
  holderName: string;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  declineReason: string | null;
  frozenByAdmin: boolean;
  requestedAt: Date;
};

const toMine = (row: Card): MyCard => ({
  id: row.id, status: row.status, holderName: row.holderName, last4: row.last4, expMonth: row.expMonth, expYear: row.expYear,
  declineReason: row.declineReason, frozenByAdmin: row.frozenByAdmin, requestedAt: row.requestedAt,
});

/** The user's current card: the live one, otherwise the latest decided one (so a decline reason can be shown). Null when there never was one. */
export async function myCard(db: Db, userId: string): Promise<MyCard | null> {
  const live = await db.card.findFirst({ where: { userId, status: { in: OPEN } } });
  if (live) return toMine(live);
  const latest = await db.card.findFirst({ where: { userId }, orderBy: [{ requestedAt: "desc" }, { id: "desc" }] });
  return latest ? toMine(latest) : null;
}

/** Only a verified user can ask for a card. One live card per user (a partial unique index backs this up). */
export async function requestCard(db: PrismaClient, input: { userId: string; idempotencyKey: string }): Promise<{ card: Card; replayed: boolean }> {
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key);
  if (replay) return { card: replay, replayed: true };
  const user = await db.user.findUnique({ where: { id: input.userId }, select: { firstName: true, lastName: true, name: true, verificationStatus: true } });
  if (!user) throw new NotFoundError("Unknown user");
  if (user.verificationStatus !== "VERIFIED") throw new ValidationError(CARD_VERIFY_FIRST);
  const holderName = (`${user.firstName} ${user.lastName}`.trim() || user.name).toUpperCase().slice(0, 60);
  try {
    const card = await db.$transaction(async (tx) => {
      const row = await tx.card.create({ data: { userId: input.userId, holderName, idempotencyKey: key } });
      await writeAudit(tx, { actorId: input.userId, action: "card.request", targetType: "Card", targetId: row.id, userId: input.userId });
      return row;
    }, TX);
    return { card, replayed: false };
  } catch (error) {
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key);
      if (winner) return { card: winner, replayed: true };
      throw new ValidationError("You already have a card or a card request");
    }
    throw error;
  }
}

/** Freeze or unfreeze one's own card. A card an administrator froze stays frozen until an administrator lifts it. */
export async function setMyCardFrozen(db: PrismaClient, input: { userId: string; frozen: boolean }): Promise<void> {
  await db.$transaction(async (tx) => {
    const result = input.frozen
      ? await tx.card.updateMany({ where: { userId: input.userId, status: "ACTIVE" }, data: { status: "FROZEN", frozenByAdmin: false, updatedAt: new Date() } })
      : await tx.card.updateMany({ where: { userId: input.userId, status: "FROZEN", frozenByAdmin: false }, data: { status: "ACTIVE", updatedAt: new Date() } });
    if (result.count === 0) {
      const live = await tx.card.findFirst({ where: { userId: input.userId, status: { in: OPEN } } });
      if (!live) throw new ValidationError("You do not have a card");
      if (!input.frozen && live.status === "FROZEN") throw new ValidationError("An administrator froze this card. Contact support to unfreeze it");
      throw new ValidationError(input.frozen ? "Only an active card can be frozen" : "Your card is not frozen");
    }
    const card = await tx.card.findFirstOrThrow({ where: { userId: input.userId, status: { in: OPEN } } });
    await writeAudit(tx, {
      actorId: input.userId, action: input.frozen ? "card.freeze" : "card.unfreeze", targetType: "Card", targetId: card.id, userId: input.userId, meta: { by: "owner" },
    });
  }, TX);
}

/** Cancels the user's live card or card request. */
export async function cancelMyCard(db: PrismaClient, input: { userId: string }): Promise<void> {
  await db.$transaction(async (tx) => {
    const live = await tx.card.findFirst({ where: { userId: input.userId, status: { in: OPEN } } });
    if (!live) throw new ValidationError("You do not have a card to cancel");
    const result = await tx.card.updateMany({ where: { id: live.id, status: { in: OPEN } }, data: { status: "CANCELLED", updatedAt: new Date() } });
    if (result.count === 0) throw new ValidationError("This card has already changed. Reload and try again");
    await writeAudit(tx, { actorId: input.userId, action: "card.cancel", targetType: "Card", targetId: live.id, userId: input.userId });
  }, TX);
}

export type CardQueueRow = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  holderName: string;
  status: CardStatus;
  last4: string | null;
  declineReason: string | null;
  frozenByAdmin: boolean;
  requestedAt: Date;
  decidedAt: Date | null;
};

const include = { user: { select: { id: true, name: true, email: true } } } satisfies Prisma.CardInclude;

function toRow(row: Prisma.CardGetPayload<{ include: typeof include }>): CardQueueRow {
  return {
    id: row.id, userId: row.user.id, userName: row.user.name, userEmail: row.user.email, holderName: row.holderName, status: row.status,
    last4: row.last4, declineReason: row.declineReason, frozenByAdmin: row.frozenByAdmin, requestedAt: row.requestedAt, decidedAt: row.decidedAt,
  };
}

/** Requests waiting for a decision, issued cards (active or frozen) and the latest declined or cancelled ones. */
export async function listCardQueue(db: PrismaClient, actorId: string): Promise<{ pending: CardQueueRow[]; issued: CardQueueRow[]; closed: CardQueueRow[] }> {
  await assertAdmin(db, actorId);
  const [pending, issued, closed] = await Promise.all([
    db.card.findMany({ where: { status: "REQUESTED" }, include, orderBy: [{ requestedAt: "asc" }, { id: "asc" }], take: 200 }),
    db.card.findMany({ where: { status: { in: ["ACTIVE", "FROZEN"] } }, include, orderBy: [{ decidedAt: "desc" }, { id: "desc" }], take: 200 }),
    db.card.findMany({ where: { status: { in: ["DECLINED", "CANCELLED"] } }, include, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 50 }),
  ]);
  return { pending: pending.map(toRow), issued: issued.map(toRow), closed: closed.map(toRow) };
}

export async function pendingCardCount(db: PrismaClient, actorId: string): Promise<number> {
  await assertAdmin(db, actorId);
  return db.card.count({ where: { status: "REQUESTED" } });
}

/** Takes the decision: only a row still in `from` matches, so of any simultaneous decisions exactly one proceeds and the rest roll back. */
async function claim(tx: Tx, cardId: string, from: CardStatus, data: Prisma.CardUpdateManyMutationInput, lost: string) {
  const card = await tx.card.findUnique({ where: { id: cardId }, select: { id: true, userId: true } });
  if (!card) throw new NotFoundError("Unknown card");
  const result = await tx.card.updateMany({ where: { id: cardId, status: from }, data: { ...data, updatedAt: new Date() } });
  if (result.count === 0) throw new ValidationError(lost);
  return card;
}

export async function approveCard(db: PrismaClient, input: { actorId: string; cardId: string; now?: Date }): Promise<{ userId: string }> {
  await assertAdmin(db, input.actorId);
  const now = input.now ?? new Date();
  const details = issue(now);
  return db.$transaction(async (tx) => {
    const card = await claim(tx, input.cardId, "REQUESTED", { status: "ACTIVE", ...details, decidedBy: input.actorId, decidedAt: now }, "This card request has already been decided");
    await tx.notification.create({
      data: { userId: card.userId, title: "Card approved", body: "Your card request was approved. It is a display-only card and cannot make payments.", popup: false, createdBy: input.actorId },
    });
    await writeAudit(tx, { actorId: input.actorId, action: "card.approve", targetType: "Card", targetId: card.id, userId: card.userId });
    return { userId: card.userId };
  }, TX);
}

export async function declineCard(db: PrismaClient, input: { actorId: string; cardId: string; reason: string }): Promise<{ userId: string }> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  return db.$transaction(async (tx) => {
    const card = await claim(tx, input.cardId, "REQUESTED", { status: "DECLINED", declineReason: reason, decidedBy: input.actorId, decidedAt: new Date() }, "This card request has already been decided");
    await tx.notification.create({
      data: { userId: card.userId, title: "Card declined", body: `Your card request was declined: ${reason}`, popup: false, createdBy: input.actorId },
    });
    await writeAudit(tx, { actorId: input.actorId, action: "card.decline", targetType: "Card", targetId: card.id, userId: card.userId, meta: { reason } });
    return { userId: card.userId };
  }, TX);
}

/** An administrator freezes an ACTIVE card or unfreezes a FROZEN one (whoever froze it). The user is notified. */
export async function adminSetCardFrozen(db: PrismaClient, input: { actorId: string; cardId: string; frozen: boolean; reason: string }): Promise<{ userId: string }> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  return db.$transaction(async (tx) => {
    const card = input.frozen
      ? await claim(tx, input.cardId, "ACTIVE", { status: "FROZEN", frozenByAdmin: true }, "Only an active card can be frozen")
      : await claim(tx, input.cardId, "FROZEN", { status: "ACTIVE", frozenByAdmin: false }, "This card is not frozen");
    await tx.notification.create({
      data: {
        userId: card.userId,
        title: input.frozen ? "Card frozen" : "Card unfrozen",
        body: input.frozen ? `Your card was frozen: ${reason}` : `Your card was unfrozen: ${reason}`,
        popup: false,
        createdBy: input.actorId,
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId, action: input.frozen ? "card.freeze" : "card.unfreeze", targetType: "Card", targetId: card.id, userId: card.userId, meta: { reason, by: "admin" },
    });
    return { userId: card.userId };
  }, TX);
}
