"use server";

import { oneOf, text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
import { ValidationError } from "@/lib/ledger/errors";
import { setReferralRate, updatePlan } from "@/lib/plans/admin";
import { PLANS } from "@/lib/roles";

export async function updatePlanAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const plan = oneOf(text(fd, "plan"), PLANS);
    if (!plan) throw new ValidationError("Unknown plan");
    await updatePlan(prisma, {
      actorId: admin.id,
      plan,
      name: text(fd, "name"),
      priceUsd: text(fd, "priceUsd"),
      durationDays: text(fd, "durationDays"),
      features: text(fd, "features").split(/\r?\n/),
      enabled: text(fd, "enabled") === "on",
    });
    return "Plan saved";
  });
}

export async function setReferralRateAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await setReferralRate(prisma, { actorId: admin.id, pct: text(fd, "pct") });
    return "Referral rate saved";
  });
}
