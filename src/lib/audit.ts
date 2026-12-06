import type { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/lib/ledger/types";

export type AuditInput = {
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  userId?: string | null;
  meta?: Prisma.InputJsonValue;
};

/** Call inside the same transaction as the change being audited. Decimals must be converted to strings first. */
export async function writeAudit(db: Db, input: AuditInput): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: input.actorId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      userId: input.userId ?? null,
      meta: input.meta,
    },
  });
}
