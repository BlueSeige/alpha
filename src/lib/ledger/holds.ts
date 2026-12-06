import type { PrismaClient } from "@/generated/prisma/client";
import type { Bucket, LedgerEntryType } from "@/generated/prisma/enums";
import { requirePositive, type Amount } from "@/lib/ledger/decimal";
import { post, runInTx, type PostResult } from "@/lib/ledger/post";

export type HoldInput = {
  accountId: string;
  symbol: string;
  amount: Amount;
  actorId?: string | null;
  reason?: string | null;
  reference?: string | null;
  idempotencyKey?: string | null;
};

async function move(db: PrismaClient, input: HoldInput, type: LedgerEntryType, legs: [Bucket, 1 | -1][]): Promise<PostResult> {
  const amount = requirePositive(input.amount);
  return runInTx(db, input.idempotencyKey, (tx) =>
    post(tx, {
      legs: legs.map(([bucket, sign]) => ({
        accountId: input.accountId,
        symbol: input.symbol,
        bucket,
        amount: sign === 1 ? amount : amount.neg(),
      })),
      type,
      actorId: input.actorId,
      reason: input.reason,
      reference: input.reference,
      idempotencyKey: input.idempotencyKey,
    }),
  );
}

/** AVAILABLE -> LOCKED. The first step of a withdrawal request. */
export const holdFunds = (db: PrismaClient, input: HoldInput) =>
  move(db, input, "HOLD", [["AVAILABLE", -1], ["LOCKED", 1]]);

/** LOCKED -> AVAILABLE. A rejected withdrawal gives the funds back. */
export const releaseHold = (db: PrismaClient, input: HoldInput) =>
  move(db, input, "RELEASE", [["AVAILABLE", 1], ["LOCKED", -1]]);

/** Removes locked funds for good. An approved withdrawal. */
export const settleHold = (db: PrismaClient, input: HoldInput) =>
  move(db, input, "WITHDRAWAL", [["LOCKED", -1]]);
