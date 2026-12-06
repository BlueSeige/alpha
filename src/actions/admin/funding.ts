"use server";

import type { AccountMode } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { keyOf, text } from "@/lib/admin/form";
import { fundUser, resetDemo, type FundAction } from "@/lib/admin/funding";
import { runAdminAction } from "@/lib/admin/run-action";

export async function fundUserAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const result = await fundUser(prisma, {
      actorId: admin.id,
      userId: text(fd, "userId"),
      mode: text(fd, "mode") as AccountMode,
      symbol: text(fd, "symbol").trim().toUpperCase(),
      action: text(fd, "action") as FundAction,
      amount: text(fd, "amount").trim(),
      reason: text(fd, "reason"),
      idempotencyKey: keyOf(fd),
    });
    return result.replayed ? "Already applied" : "Balance updated";
  });
}

export async function resetDemoAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const result = await resetDemo(prisma, {
      actorId: admin.id,
      userId: text(fd, "userId"),
      reason: text(fd, "reason"),
      idempotencyKey: keyOf(fd),
    });
    return result.entries.length === 0 && !result.replayed ? "The demo account was already empty" : "Demo account reset";
  });
}
