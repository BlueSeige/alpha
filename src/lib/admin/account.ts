import type { PrismaClient } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit";
import { sendNotification } from "@/lib/admin/notify";
import { loadUser } from "@/lib/admin/guard";
import { setVerification } from "@/lib/admin/users";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { isPlanCode } from "@/lib/plans/labels";

const DAY_MS = 86_400_000;

/** Puts the account on the chosen plan and gives it a full term from today. No payment is taken; the user is notified. */
export async function upgradeAccount(
  db: PrismaClient,
  input: { actorId: string; userId: string; plan: string; now?: Date },
): Promise<{ plan: string; until: Date }> {
  await assertAdmin(db, input.actorId);
  if (!isPlanCode(input.plan)) throw new ValidationError("Choose a plan");
  const plan = input.plan;
  const config = await db.subscriptionPlan.findUnique({ where: { plan } });
  if (!config || !config.enabled) throw new ValidationError("That plan is not available");
  const now = input.now ?? new Date();
  const until = new Date(now.getTime() + config.durationDays * DAY_MS);
  await db.$transaction(async (tx) => {
    const before = await loadUser(tx, input.userId);
    await tx.user.update({ where: { id: before.id }, data: { plan, planExpiresAt: until } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "account.upgrade",
      targetType: "User",
      targetId: before.id,
      userId: before.id,
      meta: { from: before.plan, to: plan, until: until.toISOString() },
    });
  });
  // The upgrade is committed; a failed notice must not undo it.
  await sendNotification(db, {
    actorId: input.actorId,
    userId: input.userId,
    title: "Your account was upgraded",
    body: `Your account is now on the ${config.name} plan, active until ${until.toDateString()}.`,
    popup: false,
  }).catch((error) => console.error("[account] could not notify about the upgrade", error));
  return { plan, until };
}

/** Extends the term the user's plan runs until, by the whole number of days given. */
export async function serviceAdjust(
  db: PrismaClient,
  input: { actorId: string; userId: string; days: number | string; now?: Date },
): Promise<{ until: Date }> {
  await assertAdmin(db, input.actorId);
  const days = Number(input.days);
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new ValidationError("Extend by a whole number of days between 1 and 365");
  const now = input.now ?? new Date();
  let until = now;
  await db.$transaction(async (tx) => {
    const before = await loadUser(tx, input.userId);
    const base = before.planExpiresAt && before.planExpiresAt > now ? before.planExpiresAt : now;
    until = new Date(base.getTime() + days * DAY_MS);
    await tx.user.update({ where: { id: before.id }, data: { planExpiresAt: until } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "service.adjust",
      targetType: "User",
      targetId: before.id,
      userId: before.id,
      meta: { days, from: before.planExpiresAt?.toISOString() ?? null, until: until.toISOString() },
    });
  });
  return { until };
}

/** Sets the trading progress the user's dashboard shows, a whole percentage from 0 to 100. */
export async function setTradingProgress(
  db: PrismaClient,
  input: { actorId: string; userId: string; progress: number | string },
): Promise<{ progress: number }> {
  await assertAdmin(db, input.actorId);
  const progress = Number(input.progress);
  if (!Number.isInteger(progress) || progress < 0 || progress > 100) throw new ValidationError("The progress must be a whole number from 0 to 100");
  await db.$transaction(async (tx) => {
    const before = await loadUser(tx, input.userId);
    await tx.user.update({ where: { id: before.id }, data: { tradingProgress: progress } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "user.trading_progress_set",
      targetType: "User",
      targetId: before.id,
      userId: before.id,
      meta: { from: before.tradingProgress, to: progress },
    });
  });
  return { progress };
}

/** Verifies the account in one step: the same as choosing VERIFIED, with a standing reason when none is given. */
export async function verifyAccount(
  db: PrismaClient,
  input: { actorId: string; userId: string; reason?: string },
): Promise<void> {
  await setVerification(db, {
    actorId: input.actorId,
    userId: input.userId,
    status: "VERIFIED",
    reason: input.reason?.trim() || "Verified by an administrator",
  });
}