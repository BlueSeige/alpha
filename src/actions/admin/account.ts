"use server";

import { prisma } from "@/lib/db";
import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { serviceAdjust, setTradingProgress, upgradeAccount, verifyAccount } from "@/lib/admin/account";

/** Puts the account on the chosen plan and gives it a full term from today. No payment is taken. */
export async function upgradeAccountAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { plan, until } = await upgradeAccount(prisma, {
      actorId: admin.id, userId: text(fd, "userId"), plan: text(fd, "plan"),
    });
    return `${plan} plan active until ${until.toDateString()}`;
  });
}

/** Extends the term the user's plan runs until, by the whole number of days given. */
export async function serviceAdjustAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { until } = await serviceAdjust(prisma, {
      actorId: admin.id, userId: text(fd, "userId"), days: text(fd, "days").trim(),
    });
    return `Service extended until ${until.toDateString()}`;
  });
}

/** Sets the trading progress the user's dashboard shows, a whole percentage from 0 to 100. */
export async function setTradingProgressAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { progress } = await setTradingProgress(prisma, {
      actorId: admin.id, userId: text(fd, "userId"), progress: text(fd, "progress").trim(),
    });
    return `Trading progress set to ${progress}%`;
  });
}

/** Verifies the account in one step, with a standing reason when none is given. */
export async function verifyAccountAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await verifyAccount(prisma, { actorId: admin.id, userId: text(fd, "userId"), reason: text(fd, "reason") });
    return "Account verified";
  });
}