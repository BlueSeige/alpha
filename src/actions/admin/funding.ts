"use server";

import type { AccountMode } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { keyOf, text } from "@/lib/admin/form";
import { addDeposit, fundUser, generateHistory, resetDemo, resetUserBalances, type FundAction } from "@/lib/admin/funding";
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

/** Records a deposit the admin types in, on the user's live account. No payment is processed. */
export async function addDepositAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const result = await addDeposit(prisma, {
      actorId: admin.id,
      userId: text(fd, "userId"),
      amount: text(fd, "amount").trim(),
      reason: text(fd, "reason"),
      idempotencyKey: keyOf(fd),
    });
    return result.replayed ? "Already applied" : "Deposit recorded on the live account";
  });
}

/** Zeroes every available balance of both accounts. Locked funds of open trades are kept. */
export async function resetUserBalancesAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const result = await resetUserBalances(prisma, {
      actorId: admin.id,
      userId: text(fd, "userId"),
      reason: text(fd, "reason"),
      idempotencyKey: keyOf(fd),
    });
    return result.entries.length === 0 && !result.replayed ? "The balances were already empty" : "Balances reset";
  });
}

/** Fills the live account with a plausible transaction history, backdated over the past month. */
export async function generateHistoryAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { entries } = await generateHistory(prisma, {
      actorId: admin.id,
      userId: text(fd, "userId"),
      reason: text(fd, "reason"),
      idempotencyKey: keyOf(fd),
    });
    return `${entries} history entries generated`;
  });
}
