import type { PrismaClient } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { dec, toDecimal, requirePositive, type Amount } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { assertReplayMatches, loadGroupByKey, post, runInTx, runPosting, type PostResult, type ReplayExpectation } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";

type AdjustInput = {
  actorId: string;
  accountId: string;
  symbol: string;
  amount: Amount;
  reason: string;
  idempotencyKey?: string | null;
};

export function requireReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) throw new ValidationError("A reason is required");
  if (trimmed.length > 500) throw new ValidationError("The reason is too long (maximum 500 characters)");
  return trimmed;
}

async function loadAccount(db: Db, accountId: string) {
  const account = await db.tradingAccount.findUnique({ where: { id: accountId } });
  if (!account) throw new NotFoundError("Unknown trading account");
  return account;
}

/** An operation that decides its legs from the current state looks up its key first, so a replay never recomputes. */
async function replayOf(tx: Db, key: string | null | undefined, expected: ReplayExpectation): Promise<PostResult | null> {
  if (!key) return null;
  const existing = await loadGroupByKey(tx, key);
  if (!existing) return null;
  await assertReplayMatches(tx, existing, expected);
  return existing;
}

async function adjust(db: PrismaClient, input: AdjustInput, direction: 1 | -1): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  const magnitude = requirePositive(input.amount);
  const signed = direction === 1 ? magnitude : magnitude.neg();
  const account = await loadAccount(db, input.accountId);
  return runPosting(
    db,
    {
      legs: [{ accountId: account.id, symbol: input.symbol, bucket: "AVAILABLE", amount: signed }],
      type: "ADMIN_ADJUSTMENT",
      actorId: input.actorId,
      reason,
      idempotencyKey: input.idempotencyKey,
    },
    (tx) =>
      writeAudit(tx, {
        actorId: input.actorId,
        action: direction === 1 ? "balance.credit" : "balance.debit",
        targetType: "TradingAccount",
        targetId: account.id,
        userId: account.userId,
        meta: { symbol: input.symbol, amount: magnitude.toFixed(), mode: account.mode, reason },
      }),
  );
}

export const adminCredit = (db: PrismaClient, input: AdjustInput) => adjust(db, input, 1);
export const adminDebit = (db: PrismaClient, input: AdjustInput) => adjust(db, input, -1);

export async function adminSet(
  db: PrismaClient,
  input: Omit<AdjustInput, "amount"> & { target: Amount },
): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  const target = toDecimal(input.target);
  if (target.isNegative()) throw new ValidationError("The target balance cannot be negative");

  const expected: ReplayExpectation = {
    type: "ADMIN_ADJUSTMENT",
    legs: [{ accountId: input.accountId, symbol: input.symbol }],
    exact: false,
  };
  return runInTx(db, input.idempotencyKey, async (tx) => {
    const replay = await replayOf(tx, input.idempotencyKey, expected);
    if (replay) return replay;
    const account = await loadAccount(tx, input.accountId);
    const asset = await getAsset(tx, input.symbol);
    await tx.$executeRaw`
      INSERT INTO "Balance" ("accountId", "assetId", "bucket", "amount")
      VALUES (${account.id}, ${asset.id}, 'AVAILABLE'::"Bucket", 0)
      ON CONFLICT DO NOTHING`;
    const rows = await tx.$queryRaw<{ amount: string }[]>`
      SELECT "amount"::text AS amount FROM "Balance"
      WHERE "accountId" = ${account.id} AND "assetId" = ${asset.id} AND "bucket" = 'AVAILABLE'::"Bucket"
      FOR UPDATE`;
    const current = dec(rows[0]?.amount ?? "0");
    const delta = target.minus(current);
    if (delta.isZero()) return { groupId: null, entries: [], replayed: false };

    const result = await post(tx, {
      legs: [{ accountId: account.id, symbol: asset.symbol, bucket: "AVAILABLE", amount: delta }],
      type: "ADMIN_ADJUSTMENT",
      actorId: input.actorId,
      reason,
      idempotencyKey: input.idempotencyKey,
    });
    if (!result.replayed) {
      await writeAudit(tx, {
        actorId: input.actorId,
        action: "balance.set",
        targetType: "TradingAccount",
        targetId: account.id,
        userId: account.userId,
        meta: { symbol: asset.symbol, from: current.toFixed(), to: target.toFixed(), mode: account.mode, reason },
      });
    }
    return result;
  }, expected);
}

/** Zeroes every available balance of a DEMO account. REAL accounts and accounts with locked funds are refused. */
export async function resetDemoAccount(
  db: PrismaClient,
  input: { actorId: string; accountId: string; reason: string; idempotencyKey?: string | null },
): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);

  const expected: ReplayExpectation = { type: "DEMO_RESET", legs: [{ accountId: input.accountId }], exact: false };
  return runInTx(db, input.idempotencyKey, async (tx) => {
    const replay = await replayOf(tx, input.idempotencyKey, expected);
    if (replay) return replay;
    const account = await loadAccount(tx, input.accountId);
    if (account.mode !== "DEMO") throw new ValidationError("Only a DEMO account can be reset");

    const rows = await tx.$queryRaw<{ symbol: string; bucket: string; amount: string }[]>`
      SELECT a."symbol" AS symbol, b."bucket"::text AS bucket, b."amount"::text AS amount
      FROM "Balance" b JOIN "Asset" a ON a."id" = b."assetId"
      WHERE b."accountId" = ${account.id} AND b."amount" > 0
      FOR UPDATE OF b`;
    if (rows.some((row) => row.bucket === "LOCKED")) {
      throw new ValidationError("The account has locked funds and cannot be reset");
    }
    if (rows.length === 0) return { groupId: null, entries: [], replayed: false };

    const result = await post(tx, {
      legs: rows.map((row) => ({
        accountId: account.id,
        symbol: row.symbol,
        bucket: "AVAILABLE" as const,
        amount: dec(row.amount).neg(),
      })),
      type: "DEMO_RESET",
      actorId: input.actorId,
      reason,
      idempotencyKey: input.idempotencyKey,
    });
    if (!result.replayed) {
      await writeAudit(tx, {
        actorId: input.actorId,
        action: "demo.reset",
        targetType: "TradingAccount",
        targetId: account.id,
        userId: account.userId,
        meta: { cleared: rows.map((row) => ({ symbol: row.symbol, amount: row.amount })), reason },
      });
    }
    return result;
  }, expected);
}
