"use server";

import { prisma } from "@/lib/db";
import { claimReferralRewards } from "@/lib/referrals";
import { formatUsd } from "@/lib/admin/format";
import { runUserAction } from "@/lib/user-action";

/** Claims the signed-in user's whole referral balance into their REAL USD. */
export async function claimReferralAction() {
  return runUserAction(async (user) => {
    const { amountUsd } = await claimReferralRewards(prisma, { userId: user.id });
    return `${formatUsd(amountUsd)} was added to your live USD balance.`;
  });
}
