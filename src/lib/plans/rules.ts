import type { Plan } from "@/generated/prisma/enums";
import { ValidationError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

export const PRIME_REQUIRED = "This feature needs a Prime plan. Subscribe to Prime to use it";

/**
 * The plan a user actually has right now. A paid plan ends at `planExpiresAt`; there is no job, the end is checked on every read.
 * A paid plan with no end date (set by hand by an administrator) does not expire.
 */
export function effectivePlan(plan: Plan, planExpiresAt: Date | null, now: Date = new Date()): Plan {
  if (plan === "STARTER") return "STARTER";
  if (planExpiresAt && planExpiresAt.getTime() <= now.getTime()) return "STARTER";
  return plan;
}

/** Server-side gate: refuses unless the user's effective plan is `plan`. Only copy-trading follows use it. */
export async function assertPlan(db: Db, userId: string, plan: Plan, now: Date = new Date()): Promise<void> {
  if (plan === "STARTER") return;
  const user = await db.user.findUnique({ where: { id: userId }, select: { plan: true, planExpiresAt: true } });
  if (!user || effectivePlan(user.plan, user.planExpiresAt, now) !== plan) throw new ValidationError(PRIME_REQUIRED);
}
