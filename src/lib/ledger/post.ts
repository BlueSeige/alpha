import { randomUUID } from "node:crypto";
import { Prisma, type LedgerEntry, type PrismaClient } from "@/generated/prisma/client";
import type { Bucket, LedgerEntryType } from "@/generated/prisma/enums";
import { parseAmount, type Amount } from "@/lib/ledger/decimal";
import { InsufficientFundsError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

export type Leg = { accountId: string; symbol: string; bucket: Bucket; amount: Amount };
export type PostInput = {
  legs: Leg[];
  type: LedgerEntryType;
  actorId?: string | null;
  reason?: string | null;
  reference?: string | null;
  idempotencyKey?: string | null;
};
export type PostResult = { groupId: string | null; entries: LedgerEntry[]; replayed: boolean };

// Under heavy parallel use a transaction may wait for a pooled connection.
const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 };

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

function isNegativeBalance(error: unknown): boolean {
  const text = `${(error as Error)?.message ?? ""} ${JSON.stringify((error as { meta?: unknown })?.meta ?? {})}`;
  return text.includes("Balance_amount_nonnegative") || text.includes("23514");
}

export async function loadGroupByKey(db: Db, key: string): Promise<PostResult | null> {
  const entries = await db.ledgerEntry.findMany({ where: { idempotencyKey: key }, orderBy: { legIndex: "asc" } });
  return entries.length > 0 ? { groupId: entries[0].groupId, entries, replayed: true } : null;
}

/**
 * The only function that writes LedgerEntry and Balance. Must run inside a transaction (use runPosting/runInTx).
 * Postgres enforces the no-overdraft rule through the Balance CHECK constraint.
 */
export async function post(tx: Prisma.TransactionClient, input: PostInput): Promise<PostResult> {
  if (input.legs.length === 0) throw new ValidationError("A posting needs at least one leg");
  const key = input.idempotencyKey ?? null;
  if (key) {
    const existing = await loadGroupByKey(tx, key);
    if (existing) return existing;
  }

  const symbols = [...new Set(input.legs.map((leg) => leg.symbol))];
  const assets = await tx.asset.findMany({ where: { symbol: { in: symbols } } });
  const bySymbol = new Map(assets.map((asset) => [asset.symbol, asset]));
  const prepared = input.legs.map((leg, legIndex) => {
    const asset = bySymbol.get(leg.symbol);
    if (!asset) throw new NotFoundError(`Unknown asset ${leg.symbol}`);
    if (!asset.enabled) throw new ValidationError(`${leg.symbol} is disabled`);
    return { leg, asset, legIndex, amount: parseAmount(leg.amount, asset.scale) };
  });

  const accountIds = [...new Set(input.legs.map((leg) => leg.accountId))];
  const accounts = await tx.tradingAccount.count({ where: { id: { in: accountIds } } });
  if (accounts !== accountIds.length) throw new NotFoundError("Unknown trading account");

  const groupId = randomUUID();
  const entries: LedgerEntry[] = [];
  for (const p of prepared) {
    entries.push(
      await tx.ledgerEntry.create({
        data: {
          accountId: p.leg.accountId,
          assetId: p.asset.id,
          bucket: p.leg.bucket,
          amount: p.amount,
          usdPrice: p.asset.priceUsd,
          type: input.type,
          groupId,
          idempotencyKey: key,
          legIndex: p.legIndex,
          actorId: input.actorId ?? null,
          reason: input.reason ?? null,
          reference: input.reference ?? null,
        },
      }),
    );
  }

  // A fixed lock order stops two concurrent postings from deadlocking each other.
  const ordered = [...prepared].sort(
    (a, b) =>
      a.leg.accountId.localeCompare(b.leg.accountId) ||
      a.asset.id.localeCompare(b.asset.id) ||
      a.leg.bucket.localeCompare(b.leg.bucket),
  );
  for (const p of ordered) {
    try {
      // Postgres checks CHECK constraints on the proposed INSERT row before resolving ON CONFLICT, so a negative
      // delta can never go through an upsert. Make sure the row exists with zero, then apply the delta with an UPDATE:
      // the CHECK then sees the real post-update value, under the row lock.
      await tx.$executeRaw`
        INSERT INTO "Balance" ("accountId", "assetId", "bucket", "amount")
        VALUES (${p.leg.accountId}, ${p.asset.id}, ${p.leg.bucket}::"Bucket", 0)
        ON CONFLICT ("accountId", "assetId", "bucket") DO NOTHING`;
      await tx.$executeRaw`
        UPDATE "Balance" SET "amount" = "amount" + ${p.amount.toFixed()}::numeric
        WHERE "accountId" = ${p.leg.accountId} AND "assetId" = ${p.asset.id} AND "bucket" = ${p.leg.bucket}::"Bucket"`;
    } catch (error) {
      if (isNegativeBalance(error)) {
        throw new InsufficientFundsError(p.asset.symbol, p.leg.bucket, p.amount.abs().toFixed());
      }
      throw error;
    }
  }

  return { groupId, entries, replayed: false };
}

/** Runs fn in a transaction. If a concurrent request with the same idempotency key won, returns its result. */
export async function runInTx(
  db: PrismaClient,
  idempotencyKey: string | null | undefined,
  fn: (tx: Prisma.TransactionClient) => Promise<PostResult>,
): Promise<PostResult> {
  try {
    return await db.$transaction(fn, TX_OPTIONS);
  } catch (error) {
    if (idempotencyKey && isUniqueViolation(error)) {
      const existing = await loadGroupByKey(db, idempotencyKey);
      if (existing) return existing;
    }
    throw error;
  }
}

/** post() in its own transaction, with an optional step (for example an audit row) in the same transaction. */
export function runPosting(
  db: PrismaClient,
  input: PostInput,
  afterPost?: (tx: Prisma.TransactionClient, result: PostResult) => Promise<void>,
): Promise<PostResult> {
  return runInTx(db, input.idempotencyKey, async (tx) => {
    const result = await post(tx, input);
    if (!result.replayed && afterPost) await afterPost(tx, result);
    return result;
  });
}
