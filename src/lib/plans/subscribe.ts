import { Prisma, type PrismaClient, type Subscription } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { loadUser } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { dec, parseAmount } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import { isPlanCode } from "@/lib/plans/labels";
import { accrueReferralCommission } from "@/lib/referrals";
import { requireKey } from "@/lib/transfers/request";
import { newCode } from "@/lib/transfers/rules";

const TX = { maxWait: 10_000, timeout: 20_000 };
const DAY_MS = 86_400_000;
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** A key replays only its own user's subscription. */
async function findReplay(db: Db, userId: string, key: string): Promise<Subscription | null> {
  const existing = await db.subscription.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId) throw new ValidationError("This request key was already used for a different request");
  return existing;
}

export type SubscribeInput = { userId: string; plan: string; idempotencyKey: string; /** Tests only. */ now?: Date };

/**
 * Buys or renews a paid plan, paid from the user's REAL USD (a plan belongs to the person, not to an account, and demo money
 * never buys one). One transaction: advisory lock, the append-only Subscription row, the SUBSCRIPTION posting, the user's
 * plan and end date (a renewal extends the current end), the referrer's commission, the notification and the audit row.
 */
export async function subscribe(db: PrismaClient, input: SubscribeInput): Promise<{ subscription: Subscription; replayed: boolean }> {
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key);
  if (replay) return { subscription: replay, replayed: true };

  if (!isPlanCode(input.plan)) throw new ValidationError("Choose a plan");
  const plan = input.plan;
  const config = await db.subscriptionPlan.findUnique({ where: { plan } });
  if (!config || !config.enabled) throw new ValidationError("That plan is not available");
  if (!config.priceUsd.gt(0)) throw new ValidationError(`${config.name} is free and needs no purchase`);
  if (config.durationDays < 1) throw new ValidationError("That plan is not available");
  const usd = await getAsset(db, "USD");
  const price = parseAmount(config.priceUsd.toFixed(), usd.scale);
  const now = input.now ?? new Date();
  const accountId = (await ensureTradingAccounts(db, input.userId)).REAL;

  try {
    const subscription = await db.$transaction(async (tx) => {
      // One user's purchases run one at a time, so two renewals cannot both start from the same end date.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`plan:${input.userId}`}, 0))`;
      const user = await loadUser(tx, input.userId);
      const runningUntil = user.plan === plan && user.planExpiresAt && user.planExpiresAt > now ? user.planExpiresAt : now;
      const endsAt = new Date(runningUntil.getTime() + config.durationDays * DAY_MS);
      const row = await tx.subscription.create({
        data: { reference: newCode("SUB"), userId: user.id, plan, priceUsd: price, startsAt: runningUntil, endsAt, idempotencyKey: key },
      });
      await post(tx, {
        legs: [{ accountId, symbol: "USD", bucket: "AVAILABLE", amount: dec(price).neg() }],
        type: "SUBSCRIPTION",
        actorId: input.userId,
        reason: `${config.name} plan`,
        reference: row.reference,
        idempotencyKey: `subscription:${row.id}`,
      });
      await tx.user.update({ where: { id: user.id }, data: { plan, planExpiresAt: endsAt } });
      await accrueReferralCommission(tx, { refereeId: user.id, subscriptionId: row.id, priceUsd: price });
      await tx.notification.create({
        data: {
          userId: user.id,
          title: `${config.name} activated`,
          body: `Your ${config.name} plan is active until ${endsAt.toISOString().slice(0, 10)}.`,
          popup: false,
          createdBy: user.id,
        },
      });
      await writeAudit(tx, {
        actorId: user.id,
        action: "subscription.purchase",
        targetType: "Subscription",
        targetId: row.id,
        userId: user.id,
        meta: { plan, priceUsd: price.toFixed(), startsAt: runningUntil.toISOString(), endsAt: endsAt.toISOString(), renewal: runningUntil !== now },
      });
      return row;
    }, TX);
    return { subscription, replayed: false };
  } catch (error) {
    // A simultaneous request with the same key won: hand back its subscription.
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key);
      if (winner) return { subscription: winner, replayed: true };
    }
    throw error;
  }
}
