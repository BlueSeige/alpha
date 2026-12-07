import type { PrismaClient } from "@/generated/prisma/client";
import type { Plan } from "@/generated/prisma/enums";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { dec, requirePositive } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { PLAN_LIMITS } from "@/lib/plans/labels";
import { COMMISSION_KEY, commissionPct } from "@/lib/referrals";

const TX = { maxWait: 10_000, timeout: 20_000 };
const MAX_PRICE_USD = dec("1000000");

export type PlanAdminRow = {
  plan: Plan;
  name: string;
  priceUsd: string;
  durationDays: number;
  features: string[];
  enabled: boolean;
  updatedAt: Date;
};

export async function listPlansAdmin(db: PrismaClient, actorId: string): Promise<{ plans: PlanAdminRow[]; commissionPct: string }> {
  await assertAdmin(db, actorId);
  const [rows, pct] = await Promise.all([db.subscriptionPlan.findMany({ orderBy: { priceUsd: "asc" } }), commissionPct(db)]);
  return {
    plans: rows.map((row) => ({
      plan: row.plan,
      name: row.name,
      priceUsd: row.priceUsd.toFixed(),
      durationDays: row.durationDays,
      features: row.features,
      enabled: row.enabled,
      updatedAt: row.updatedAt,
    })),
    commissionPct: pct.toFixed(),
  };
}

export type UpdatePlanInput = {
  actorId: string;
  plan: Plan;
  name: string;
  priceUsd: string;
  durationDays: string;
  features: string[];
  enabled: boolean;
};

/** Edits a plan's name, price, length, feature list and availability. Starter stays free and always on: only its text can change. */
export async function updatePlan(db: PrismaClient, input: UpdatePlanInput): Promise<void> {
  await assertAdmin(db, input.actorId);
  const name = input.name.trim();
  if (!name) throw new ValidationError("A plan name is required");
  if (name.length > PLAN_LIMITS.nameMax) throw new ValidationError(`The name is too long (maximum ${PLAN_LIMITS.nameMax} characters)`);
  const features = input.features.map((line) => line.trim()).filter(Boolean);
  if (features.length > PLAN_LIMITS.featuresMax) throw new ValidationError(`At most ${PLAN_LIMITS.featuresMax} features`);
  if (features.some((line) => line.length > PLAN_LIMITS.featureMax)) {
    throw new ValidationError(`A feature is too long (maximum ${PLAN_LIMITS.featureMax} characters)`);
  }

  const paid = input.plan !== "STARTER";
  let price = dec(0);
  let durationDays = 0;
  if (paid) {
    const usd = await getAsset(db, "USD");
    price = requirePositive(input.priceUsd.trim());
    if (price.decimalPlaces() > usd.scale) throw new ValidationError(`The price has too many decimal places (maximum ${usd.scale})`);
    if (price.gt(MAX_PRICE_USD)) throw new ValidationError("The price is too high (maximum $1,000,000)");
    if (!/^\d{1,3}$/.test(input.durationDays.trim())) throw new ValidationError("The length must be a whole number of days");
    durationDays = Number(input.durationDays.trim());
    if (durationDays < 1 || durationDays > PLAN_LIMITS.durationMax) {
      throw new ValidationError(`The length must be from 1 to ${PLAN_LIMITS.durationMax} days`);
    }
  }

  await db.$transaction(async (tx) => {
    const before = await tx.subscriptionPlan.findUnique({ where: { plan: input.plan } });
    if (!before) throw new NotFoundError("Unknown plan");
    const enabled = paid ? input.enabled : true;
    await tx.subscriptionPlan.update({
      where: { plan: input.plan },
      data: { name, priceUsd: paid ? price : before.priceUsd, durationDays: paid ? durationDays : before.durationDays, features, enabled },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "plan.update",
      targetType: "SubscriptionPlan",
      targetId: input.plan,
      meta: {
        from: { name: before.name, priceUsd: before.priceUsd.toFixed(), durationDays: before.durationDays, features: before.features, enabled: before.enabled },
        to: { name, priceUsd: (paid ? price : before.priceUsd).toFixed(), durationDays: paid ? durationDays : before.durationDays, features, enabled },
      },
    });
  }, TX);
}

/** Sets the referral commission percentage (0 to 50, at most two decimals). */
export async function setReferralRate(db: PrismaClient, input: { actorId: string; pct: string }): Promise<void> {
  await assertAdmin(db, input.actorId);
  const text = input.pct.trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) throw new ValidationError(`Enter a percentage from 0 to ${PLAN_LIMITS.rateMax}, with at most two decimals`);
  const pct = dec(text);
  if (pct.gt(PLAN_LIMITS.rateMax)) throw new ValidationError(`The rate cannot be more than ${PLAN_LIMITS.rateMax}%`);
  await db.$transaction(async (tx) => {
    const before = await commissionPct(tx);
    await tx.platformSetting.upsert({
      where: { key: COMMISSION_KEY },
      create: { key: COMMISSION_KEY, value: pct.toFixed(), updatedBy: input.actorId },
      update: { value: pct.toFixed(), updatedBy: input.actorId },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "referral.rate_set",
      targetType: "PlatformSetting",
      targetId: COMMISSION_KEY,
      meta: { from: before.toFixed(), to: pct.toFixed() },
    });
  }, TX);
}

export type SubscriptionRow = {
  id: string;
  reference: string;
  userId: string;
  userName: string;
  userEmail: string;
  plan: Plan;
  priceUsd: string;
  startsAt: Date;
  endsAt: Date;
  createdAt: Date;
};

/** The newest purchases and renewals, for the Levels page. */
export async function listSubscriptions(db: PrismaClient, actorId: string, limit = 25): Promise<SubscriptionRow[]> {
  await assertAdmin(db, actorId);
  const rows = await db.subscription.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: Math.min(Math.max(Math.floor(limit), 1), 100),
    include: { user: { select: { name: true, email: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    reference: row.reference,
    userId: row.userId,
    userName: row.user.name,
    userEmail: row.user.email,
    plan: row.plan,
    priceUsd: row.priceUsd.toFixed(),
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    createdAt: row.createdAt,
  }));
}
