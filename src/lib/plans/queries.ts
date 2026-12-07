import type { Plan } from "@/generated/prisma/enums";
import { ensureTradingAccounts } from "@/lib/accounts";
import { availableOf } from "@/lib/ledger/balances";
import type { Db } from "@/lib/ledger/types";
import { effectivePlan } from "@/lib/plans/rules";

export type PlanCard = { plan: Plan; name: string; priceUsd: string; durationDays: number; features: string[] };
export type SubscribeView = {
  plans: PlanCard[];
  current: Plan;
  expiresAt: Date | null;
  /** REAL USD available: the money a plan is paid from. */
  realUsd: string;
  history: { id: string; reference: string; plan: Plan; priceUsd: string; startsAt: Date; endsAt: Date }[];
};

/** Everything the Subscribe page shows. Only enabled plans are offered; Starter is always shown as the free tier. */
export async function loadSubscribeView(db: Db, userId: string, now: Date = new Date()): Promise<SubscribeView> {
  const accountId = (await ensureTradingAccounts(db, userId)).REAL;
  const [plans, user, realUsd, history] = await Promise.all([
    db.subscriptionPlan.findMany({ where: { enabled: true }, orderBy: { priceUsd: "asc" } }),
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { plan: true, planExpiresAt: true } }),
    availableOf(db, accountId, "USD"),
    db.subscription.findMany({ where: { userId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 10 }),
  ]);
  const current = effectivePlan(user.plan, user.planExpiresAt, now);
  return {
    plans: plans.map((p) => ({ plan: p.plan, name: p.name, priceUsd: p.priceUsd.toFixed(), durationDays: p.durationDays, features: p.features })),
    current,
    expiresAt: current === "STARTER" ? null : user.planExpiresAt,
    realUsd: realUsd.toFixed(),
    history: history.map((h) => ({ id: h.id, reference: h.reference, plan: h.plan, priceUsd: h.priceUsd.toFixed(), startsAt: h.startsAt, endsAt: h.endsAt })),
  };
}
