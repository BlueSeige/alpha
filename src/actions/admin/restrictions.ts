"use server";

import { prisma } from "@/lib/db";
import { oneOf, text } from "@/lib/admin/form";
import { liftRestriction, restrictUser } from "@/lib/admin/restrictions";
import { runAdminAction } from "@/lib/admin/run-action";
import { setVerification } from "@/lib/admin/users";
import { ValidationError } from "@/lib/ledger/errors";
import { VERIFICATION_STATUSES } from "@/lib/roles";

const KINDS = ["SUSPENDED", "WITHDRAWALS_LOCKED", "TRADING_LOCKED"] as const;

export async function setRestrictionAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const kind = oneOf(text(fd, "kind"), KINDS);
    if (!kind) throw new ValidationError("Unknown restriction");
    const input = { actorId: admin.id, userId: text(fd, "userId"), kind, reason: text(fd, "reason") };
    if (text(fd, "op") === "off") {
      await liftRestriction(prisma, input);
      return "Restriction lifted";
    }
    await restrictUser(prisma, input);
    return "Restriction applied";
  });
}

export async function setVerificationAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const status = oneOf(text(fd, "status"), VERIFICATION_STATUSES);
    if (!status) throw new ValidationError("Unknown verification status");
    await setVerification(prisma, { actorId: admin.id, userId: text(fd, "userId"), status, reason: text(fd, "reason") });
    return "Verification status saved";
  });
}
