import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { RestrictionKind } from "@/generated/prisma/enums";
import { RestrictedError } from "@/lib/admin/errors";
import { loadUser } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { requireReason } from "@/lib/ledger/admin";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";

const AUDIT: Record<RestrictionKind, { on: string; off: string }> = {
  SUSPENDED: { on: "user.suspend", off: "user.unsuspend" },
  WITHDRAWALS_LOCKED: { on: "user.lock_withdrawals", off: "user.unlock_withdrawals" },
  TRADING_LOCKED: { on: "user.lock_trading", off: "user.unlock_trading" },
};

type Input = { actorId: string; userId: string; kind: RestrictionKind; reason: string };

export async function restrictUser(db: PrismaClient, input: Input): Promise<void> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  if (input.userId === input.actorId) throw new ValidationError("Administrators cannot be restricted");
  try {
    await db.$transaction(async (tx) => {
      const target = await loadUser(tx, input.userId);
      if (target.role === "ADMIN") throw new ValidationError("Administrators cannot be restricted");
      await tx.userRestriction.create({ data: { userId: target.id, kind: input.kind, reason, createdBy: input.actorId } });
      if (input.kind === "SUSPENDED") {
        await tx.user.update({ where: { id: target.id }, data: { suspendedAt: new Date() } });
        await tx.session.deleteMany({ where: { userId: target.id } });
      }
      await writeAudit(tx, {
        actorId: input.actorId,
        action: AUDIT[input.kind].on,
        targetType: "User",
        targetId: target.id,
        userId: target.id,
        meta: { reason },
      });
    });
  } catch (error) {
    // The partial unique index allows one active restriction of each kind per user.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ValidationError("The user already has this restriction");
    }
    throw error;
  }
}

export async function liftRestriction(db: PrismaClient, input: Input): Promise<void> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  await db.$transaction(async (tx) => {
    const target = await loadUser(tx, input.userId);
    const lifted = await tx.userRestriction.updateMany({
      where: { userId: target.id, kind: input.kind, liftedAt: null },
      data: { liftedAt: new Date(), liftedBy: input.actorId },
    });
    if (lifted.count === 0) throw new ValidationError("No active restriction of that kind");
    if (input.kind === "SUSPENDED") await tx.user.update({ where: { id: target.id }, data: { suspendedAt: null } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: AUDIT[input.kind].off,
      targetType: "User",
      targetId: target.id,
      userId: target.id,
      meta: { reason },
    });
  });
}

export async function getActiveRestrictions(db: Db, userId: string) {
  const rows = await db.userRestriction.findMany({ where: { userId, liftedAt: null }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({ kind: r.kind, reason: r.reason, createdAt: r.createdAt }));
}

async function assertNotRestricted(db: Db, userId: string, lock: RestrictionKind): Promise<void> {
  const row = await db.userRestriction.findFirst({
    where: { userId, liftedAt: null, kind: { in: ["SUSPENDED", lock] } },
    orderBy: { kind: "asc" }, // SUSPENDED is declared first in the enum, so it is reported first
  });
  if (row) throw new RestrictedError(row.kind, row.reason);
}

/** Sub-project 3 calls this before it creates a withdrawal request. */
export const assertCanWithdraw = (db: Db, userId: string) => assertNotRestricted(db, userId, "WITHDRAWALS_LOCKED");
/** Sub-project 4 calls this before it places a trade. */
export const assertCanTrade = (db: Db, userId: string) => assertNotRestricted(db, userId, "TRADING_LOCKED");

export async function suspensionMessage(db: Db, userId: string): Promise<string | null> {
  const row = await db.userRestriction.findFirst({ where: { userId, kind: "SUSPENDED", liftedAt: null } });
  return row ? `Your account is suspended: ${row.reason}. Contact support.` : null;
}
