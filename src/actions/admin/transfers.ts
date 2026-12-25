"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
import { createWithdrawalCode, emailWithdrawalCode, setWithdrawalCodeEnabled } from "@/lib/transfers/codes";
import { saveBankDetail } from "@/lib/transfers/bank-details";
import { approveWithdrawal, confirmDeposit, declineDeposit, declineWithdrawal } from "@/lib/transfers/decide";

export async function confirmDepositAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await confirmDeposit(prisma, { actorId: admin.id, transferId: text(fd, "transferId"), receivedAmount: text(fd, "receivedAmount").trim() });
    return `Deposit ${reference} confirmed`;
  });
}

export async function declineDepositAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await declineDeposit(prisma, { actorId: admin.id, transferId: text(fd, "transferId"), reason: text(fd, "reason") });
    return `Deposit ${reference} declined`;
  });
}

export async function approveWithdrawalAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await approveWithdrawal(prisma, { actorId: admin.id, transferId: text(fd, "transferId") });
    return `Withdrawal ${reference} approved`;
  });
}

export async function declineWithdrawalAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await declineWithdrawal(prisma, { actorId: admin.id, transferId: text(fd, "transferId"), reason: text(fd, "reason") });
    return `Withdrawal ${reference} declined`;
  });
}

export async function saveBankDetailAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await saveBankDetail(prisma, {
      actorId: admin.id,
      country: text(fd, "country"),
      recipientName: text(fd, "recipientName"),
      recipientAddress: text(fd, "recipientAddress"),
      accountNumber: text(fd, "accountNumber"),
      routingNumber: text(fd, "routingNumber"),
      bankName: text(fd, "bankName"),
      enabled: text(fd, "enabled") === "on",
    });
    return "Bank details saved";
  });
}

/** Prepares one single-use withdrawal code. An empty code field generates one. */
export async function createWithdrawalCodeAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const code = await createWithdrawalCode(prisma, {
      actorId: admin.id,
      code: text(fd, "code").trim() || undefined,
      label: text(fd, "label").trim() || undefined,
      userEmail: text(fd, "userEmail").trim() || undefined,
      enabled: text(fd, "enabled") === "on",
    });
    return `Withdrawal code ${code.code} created`;
  });
}

export async function setWithdrawalCodeEnabledAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const code = await setWithdrawalCodeEnabled(prisma, {
      actorId: admin.id,
      id: text(fd, "id"),
      enabled: text(fd, "enabled") === "on",
    });
    return `Withdrawal code ${code.code} ${code.enabled ? "enabled" : "disabled"}`;
  });
}

/** Sends one code by email: to the address typed, or to the assigned user's when left empty. */
export async function emailWithdrawalCodeAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { to, code } = await emailWithdrawalCode(prisma, {
      actorId: admin.id,
      codeId: text(fd, "id"),
      email: text(fd, "email").trim() || undefined,
    });
    return `Withdrawal code ${code} emailed to ${to}`;
  });
}
