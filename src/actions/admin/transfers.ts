"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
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
