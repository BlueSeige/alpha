import { Prisma, type EarnPosition, type PrismaClient } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { assertCanTrade } from "@/lib/admin/restrictions";
import { writeAudit } from "@/lib/audit";
import { COPY_NOT_OPEN } from "@/lib/earn/labels";
import { assertPlatformProductAllowed } from "@/lib/earn/rules";
import { dec, parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import type { AccountMode } from "@/lib/mode";
import { requireKey } from "@/lib/transfers/request";
import { newCode } from "@/lib/transfers/rules";

const TX = { maxWait: 10_000, timeout: 20_000 };
const DAY_MS = 86_400_000;
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** A key replays only its own user's position. */
async function findReplay(db: Db, userId: string, key: string): Promise<EarnPosition | null> {
  const existing = await db.earnPosition.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId) throw new ValidationError("This request key was already used for a different request");
  return existing;
}

export type OpenPositionInput = { userId: string; mode: AccountMode; productId: string; amount: string; idempotencyKey: string; /** Tests only. */ now?: Date };

/**
 * Opens a stake, mining contract or real-estate investment: one transaction creates the position (copying the product's ROI and
 * term onto it) and moves the amount AVAILABLE -> LOCKED (EARN_OPEN). The ledger's no-overdraft rule refuses an amount above the
 * available balance. The user comes from the session and the mode from the active account. A REAL account needs Simulation mode.
 * Copy trading opens in a later batch.
 */
export async function openPosition(db: PrismaClient, input: OpenPositionInput): Promise<{ position: EarnPosition; replayed: boolean }> {
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key);
  if (replay) return { position: replay, replayed: true };
  assertPlatformProductAllowed(input.mode);
  await assertCanTrade(db, input.userId);

  const product = await db.earnProduct.findUnique({ where: { id: input.productId }, include: { asset: true } });
  if (!product || !product.enabled || !product.asset.enabled) throw new ValidationError("That product is not available");
  if (product.kind === "COPY") throw new ValidationError(COPY_NOT_OPEN);
  if (!product.termDays) throw new ValidationError("That product is not available");
  const { asset } = product;
  const amount = parseAmount(requirePositive(input.amount.trim()), asset.scale);
  if (amount.lt(product.minAmount)) throw new ValidationError(`The minimum is ${product.minAmount.toFixed()} ${asset.symbol}`);
  if (product.maxAmount && amount.gt(product.maxAmount)) throw new ValidationError(`The maximum is ${product.maxAmount.toFixed()} ${asset.symbol}`);

  const now = input.now ?? new Date();
  const accountId = (await ensureTradingAccounts(db, input.userId))[input.mode];
  try {
    const position = await db.$transaction(async (tx) => {
      const row = await tx.earnPosition.create({
        data: {
          reference: newCode("ERN"), productId: product.id, kind: product.kind, userId: input.userId, accountId, assetId: asset.id,
          principal: amount, roiPct: product.roiPct, termDays: product.termDays, startedAt: now,
          maturesAt: new Date(now.getTime() + product.termDays! * DAY_MS), idempotencyKey: key,
        },
      });
      await post(tx, {
        legs: [
          { accountId, symbol: asset.symbol, bucket: "AVAILABLE", amount: dec(amount).neg() },
          { accountId, symbol: asset.symbol, bucket: "LOCKED", amount },
        ],
        type: "EARN_OPEN",
        actorId: input.userId,
        reason: `${product.name} position opened`,
        reference: row.reference,
        idempotencyKey: `earn:${row.id}:open`,
      });
      await writeAudit(tx, {
        actorId: input.userId, action: "earn.open", targetType: "EarnPosition", targetId: row.id, userId: input.userId,
        meta: {
          product: product.name, productId: product.id, kind: product.kind, mode: input.mode, asset: asset.symbol,
          principal: amount.toFixed(), roiPct: product.roiPct.toFixed(), termDays: product.termDays, maturesAt: row.maturesAt?.toISOString() ?? null,
        },
      });
      return row;
    }, TX);
    return { position, replayed: false };
  } catch (error) {
    // A simultaneous request with the same key won: hand back its position.
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key);
      if (winner) return { position: winner, replayed: true };
    }
    throw error;
  }
}
