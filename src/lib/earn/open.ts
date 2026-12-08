import { Prisma, type EarnPosition, type PrismaClient } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { assertCanTrade } from "@/lib/admin/restrictions";
import { writeAudit } from "@/lib/audit";
import { toProfile } from "@/lib/earn/queries";
import { assertPlatformProductAllowed } from "@/lib/earn/rules";
import { dec, parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { assertPlan } from "@/lib/plans/rules";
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

export type OpenPositionInput = { userId: string; mode: AccountMode; productId: string; amount: string; /** Real estate: the whole shares to buy. When absent the amount must be a whole number of shares. */ units?: string; idempotencyKey: string; /** Tests only. */ now?: Date };

/**
 * Opens a stake, mining contract or real-estate investment: one transaction creates the position (copying the product's ROI and
 * term onto it) and moves the amount AVAILABLE -> LOCKED (EARN_OPEN). The ledger's no-overdraft rule refuses an amount above the
 * available balance. The user comes from the session and the mode from the active account. A REAL account needs Simulation mode.
 * Real estate is bought in whole shares (one share costs the product's minimum) and the shares are claimed atomically, so a project
 * cannot be oversold. Copy trading needs the Prime plan, has no end date and snapshots the expert's profit share.
 */
export async function openPosition(db: PrismaClient, input: OpenPositionInput): Promise<{ position: EarnPosition; replayed: boolean }> {
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key);
  if (replay) return { position: replay, replayed: true };
  assertPlatformProductAllowed(input.mode);
  await assertCanTrade(db, input.userId);

  const product = await db.earnProduct.findUnique({ where: { id: input.productId }, include: { asset: true } });
  if (!product || !product.enabled || !product.asset.enabled) throw new ValidationError("That product is not available");
  const { asset } = product;
  const isCopy = product.kind === "COPY";
  const isRealEstate = product.kind === "REAL_ESTATE";
  if (!isCopy && !product.termDays) throw new ValidationError("That product is not available");
  if (isCopy) await assertPlan(db, input.userId, "PRIME", input.now);
  const profitSharePct = isCopy ? (toProfile(product.profile)?.profitSharePct ?? null) : null;
  if (isCopy && profitSharePct === null) throw new ValidationError("That product is not available");

  let amount: Prisma.Decimal;
  let units: number | null = null;
  if (isRealEstate) {
    const price = dec(product.minAmount);
    const raw = (input.units ?? "").trim();
    const parsed = raw ? Number(raw) : dec(parseAmount(requirePositive(input.amount.trim()), asset.scale)).div(price).toNumber();
    if (raw && !/^\d{1,9}$/.test(raw)) throw new ValidationError("Enter a whole number of shares");
    if (!Number.isInteger(parsed) || parsed < 1) throw new ValidationError(`Enter a whole number of shares of ${price.toFixed()} ${asset.symbol} each`);
    units = parsed;
    amount = price.times(units);
    if (product.totalUnits !== null && units > product.totalUnits - product.unitsSold) throw new ValidationError("Not enough shares are left in this project");
  } else {
    amount = parseAmount(requirePositive(input.amount.trim()), asset.scale);
  }
  if (amount.lt(product.minAmount)) throw new ValidationError(`The minimum is ${product.minAmount.toFixed()} ${asset.symbol}`);
  if (product.maxAmount && amount.gt(product.maxAmount)) throw new ValidationError(`The maximum is ${product.maxAmount.toFixed()} ${asset.symbol}`);

  const now = input.now ?? new Date();
  const accountId = (await ensureTradingAccounts(db, input.userId))[input.mode];
  try {
    const position = await db.$transaction(async (tx) => {
      if (isCopy) {
        // Two different keys must not open two copies of the same expert.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`earn-copy:${accountId}:${product.id}`}, 0))`;
        const running = await tx.earnPosition.count({ where: { accountId, productId: product.id, status: "ACTIVE" } });
        if (running > 0) throw new ValidationError("You are already copying this expert");
      }
      if (units !== null) {
        // The atomic claim: the row is only updated while enough shares are left, so of two buyers racing for the last shares one loses.
        const claimed = await tx.$executeRaw`
          UPDATE "EarnProduct" SET "unitsSold" = "unitsSold" + ${units}::int
          WHERE "id" = ${product.id} AND "enabled" = true AND ("totalUnits" IS NULL OR "unitsSold" + ${units}::int <= "totalUnits")`;
        if (claimed === 0) throw new ValidationError("Not enough shares are left in this project");
      }
      const row = await tx.earnPosition.create({
        data: {
          reference: newCode("ERN"), productId: product.id, kind: product.kind, userId: input.userId, accountId, assetId: asset.id,
          principal: amount, units, roiPct: product.roiPct, termDays: product.termDays, profitSharePct, startedAt: now,
          maturesAt: product.termDays ? new Date(now.getTime() + product.termDays * DAY_MS) : null, idempotencyKey: key,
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
          principal: amount.toFixed(), units, profitSharePct, roiPct: product.roiPct.toFixed(), termDays: product.termDays, maturesAt: row.maturesAt?.toISOString() ?? null,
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
