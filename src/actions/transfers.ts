"use server";

import { keyOf, text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { ValidationError } from "@/lib/ledger/errors";
import { getAccountMode } from "@/lib/mode-server";
import { MAX_PROOF_BYTES, type ProofInput } from "@/lib/transfers/proof";
import { requestDeposit, requestWithdrawal } from "@/lib/transfers/request";
import { runUserAction } from "@/lib/user-action";

/** Checks the size before reading the file, so an oversize upload is never pulled into memory. */
async function proofFrom(fd: FormData): Promise<ProofInput | null> {
  const file = fd.get("proof");
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_PROOF_BYTES) throw new ValidationError("The file is too large (maximum 4 MB)");
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}

const optional = (fd: FormData, key: string) => text(fd, key).trim() || undefined;

export async function requestDepositAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { replayed } = await requestDeposit(prisma, {
      userId: user.id,
      mode: await getAccountMode(),
      method: text(fd, "method"),
      symbol: optional(fd, "symbol"),
      network: optional(fd, "network"),
      provider: optional(fd, "provider"),
      country: optional(fd, "country"),
      amount: text(fd, "amount").trim(),
      proof: await proofFrom(fd),
      idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed ? "This deposit was already submitted." : "Deposit submitted. We will notify you when it is confirmed.";
  });
}

export async function requestWithdrawalAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { replayed } = await requestWithdrawal(prisma, {
      userId: user.id,
      mode: await getAccountMode(),
      method: text(fd, "method"),
      symbol: text(fd, "symbol").trim().toUpperCase(),
      network: optional(fd, "network"),
      address: optional(fd, "address"),
      bankDetails: optional(fd, "bankDetails"),
      amount: text(fd, "amount").trim(),
      code: text(fd, "code").trim(),
      idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed ? "This withdrawal was already requested." : "Withdrawal requested. The funds are locked until it is reviewed.";
  });
}
