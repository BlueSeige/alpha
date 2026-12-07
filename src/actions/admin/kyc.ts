"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
import { approveKyc, rejectKyc } from "@/lib/kyc/review";

export async function approveKycAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await approveKyc(prisma, { actorId: admin.id, submissionId: text(fd, "submissionId") });
    return "Identity approved";
  });
}

export async function rejectKycAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await rejectKyc(prisma, { actorId: admin.id, submissionId: text(fd, "submissionId"), reason: text(fd, "reason") });
    return "Identity request declined";
  });
}
