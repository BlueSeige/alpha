import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { PrismaClient, WithdrawalCode } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit";
import { parseOrThrow } from "@/lib/admin/guard";
import { sendMail, type Mail } from "@/lib/email";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";

/** No look-alike letters (0/O, 1/I/L), so a code read over chat or email is typed correctly. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A fresh single-use code, e.g. WD-7K4M-9XQR. */
export function generateWithdrawalCode(): string {
  let body = "";
  for (const byte of randomBytes(8)) body += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return `WD-${body.slice(0, 4)}-${body.slice(4)}`;
}

/** Codes are compared case-insensitively and without spaces. */
export function normalizeWithdrawalCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

const createSchema = z.object({
  code: z
    .string()
    .min(4, "A code must be at least 4 characters")
    .max(32, "A code is too long (maximum 32 characters)")
    .regex(/^[A-Za-z0-9-]+$/, "A code may contain letters, numbers and dashes only"),
  label: z.string().max(100, "The label is too long (maximum 100 characters)"),
  userEmail: z.email().optional(),
  enabled: z.boolean(),
});

/**
 * Admin only. Prepares one single-use withdrawal code. The code is typed or generated, may carry a label, and may be assigned to
 * one user by email; an unassigned code works for any user. Hand it over by support chat or email.
 */
export async function createWithdrawalCode(
  db: PrismaClient,
  input: { actorId: string; code?: string; label?: string; userEmail?: string; enabled?: boolean },
): Promise<WithdrawalCode> {
  await assertAdmin(db, input.actorId);
  const data = parseOrThrow(createSchema, {
    code: normalizeWithdrawalCode(input.code ?? "") || generateWithdrawalCode(),
    label: input.label?.trim() ?? "",
    userEmail: input.userEmail?.trim() || undefined,
    enabled: input.enabled ?? true,
  });
  return db.$transaction(async (tx) => {
    if (await tx.withdrawalCode.findUnique({ where: { code: data.code } })) {
      throw new ValidationError(`The code ${data.code} already exists`);
    }
    const target = data.userEmail ? await tx.user.findUnique({ where: { email: data.userEmail } }) : null;
    if (data.userEmail && !target) throw new ValidationError(`No user with the email ${data.userEmail}`);
    const row = await tx.withdrawalCode.create({
      data: { code: data.code, label: data.label, enabled: data.enabled, userId: target?.id ?? null, createdBy: input.actorId },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "withdrawal_code.create",
      targetType: "WithdrawalCode",
      targetId: row.id,
      userId: target?.id ?? null,
      meta: { code: row.code, label: row.label, enabled: row.enabled, assignedTo: target?.email ?? null },
    });
    return row;
  });
}

/** Admin only. Enables or disables a code without using it. */
export async function setWithdrawalCodeEnabled(
  db: PrismaClient,
  input: { actorId: string; id: string; enabled: boolean },
): Promise<WithdrawalCode> {
  await assertAdmin(db, input.actorId);
  if (!(await db.withdrawalCode.findUnique({ where: { id: input.id } }))) throw new NotFoundError("Unknown withdrawal code");
  const row = await db.withdrawalCode.update({ where: { id: input.id }, data: { enabled: input.enabled } });
  await writeAudit(db, {
    actorId: input.actorId,
    action: "withdrawal_code.update",
    targetType: "WithdrawalCode",
    targetId: row.id,
    meta: { enabled: row.enabled },
  });
  return row;
}

export type WithdrawalCodeView = {
  id: string;
  code: string;
  label: string;
  enabled: boolean;
  assignedTo: string | null;
  usedAt: Date | null;
  usedBy: string | null;
  createdAt: Date;
};

/** Admin only. Every code, newest first, with the assigned and using users shown by email. */
export async function listWithdrawalCodes(db: Db, actorId: string): Promise<WithdrawalCodeView[]> {
  await assertAdmin(db, actorId);
  const rows = await db.withdrawalCode.findMany({ include: { user: true, usedBy: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200 });
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    label: row.label,
    enabled: row.enabled,
    assignedTo: row.user?.email ?? null,
    usedAt: row.usedAt,
    usedBy: row.usedBy?.email ?? null,
    createdAt: row.createdAt,
  }));
}

/**
 * Admin only. Emails one code to the assigned user, or to the address given instead. Sends through the shared mail helper, so
 * without a Resend key it lands in the dev outbox.
 */
export async function emailWithdrawalCode(
  db: PrismaClient,
  input: { actorId: string; codeId: string; email?: string },
  send: (mail: Mail) => Promise<void> = sendMail,
): Promise<{ to: string; code: string }> {
  await assertAdmin(db, input.actorId);
  const row = await db.withdrawalCode.findUnique({ where: { id: input.codeId }, include: { user: true } });
  if (!row) throw new NotFoundError("Unknown withdrawal code");
  const to = input.email?.trim() || row.user?.email || "";
  if (!z.email().safeParse(to).success) throw new ValidationError("Enter a valid email address to send the code to");
  try {
    await send({
      to,
      subject: "Your withdrawal code",
      text: `Your withdrawal code is ${row.code}.\n\nEnter it in the withdrawal form to request a withdrawal. Each code can be used once.`,
    });
  } catch (error) {
    console.error("[mail] withdrawal code email failed", error);
    throw new ValidationError("Could not send the email. Nothing was recorded as sent.");
  }
  await writeAudit(db, {
    actorId: input.actorId,
    action: "withdrawal_code.email",
    targetType: "WithdrawalCode",
    targetId: row.id,
    userId: row.user?.id ?? null,
    meta: { code: row.code, to },
  });
  return { to, code: row.code };
}

/**
 * Called inside the withdrawal request transaction: checks the code the user typed and marks it used. A code works once, only
 * while enabled, and an assigned code only for its user. Throws a clear message for every refusal.
 */
export async function consumeWithdrawalCode(tx: Db, input: { userId: string; code: string }): Promise<WithdrawalCode> {
  const normalized = normalizeWithdrawalCode(input.code);
  if (!normalized) throw new ValidationError("Enter your withdrawal code");
  const row = await tx.withdrawalCode.findUnique({ where: { code: normalized } });
  if (!row) throw new ValidationError("That withdrawal code is not valid");
  if (!row.enabled) throw new ValidationError("That withdrawal code is no longer active");
  if (row.usedAt) throw new ValidationError("That withdrawal code has already been used");
  if (row.userId && row.userId !== input.userId) throw new ValidationError("That withdrawal code belongs to another account");
  const claimed = await tx.withdrawalCode.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedById: input.userId, usedAt: new Date() },
  });
  if (claimed.count === 0) throw new ValidationError("That withdrawal code has already been used");
  return row;
}