import { Prisma, type PrismaClient, type SignalPurchase } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { assertPlatformProductAllowed } from "@/lib/earn/rules";
import { dec, parseAmount } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import type { AccountMode } from "@/lib/mode";
import { requireKey } from "@/lib/transfers/request";
import { newCode } from "@/lib/transfers/rules";

const TX = { maxWait: 10_000, timeout: 20_000 };
const DAY_MS = 86_400_000;
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

async function findReplay(db: Db, userId: string, key: string): Promise<SignalPurchase | null> {
  const existing = await db.signalPurchase.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId) throw new ValidationError("This request key was already used for a different request");
  return existing;
}

export type PurchaseSignalInput = { userId: string; mode: AccountMode; planId: string; idempotencyKey: string; /** Tests only. */ now?: Date };

/**
 * Buys a signal plan from the active account's USD (no separate signal wallet). One transaction: advisory lock, the append-only
 * SignalPurchase (a repeat purchase of the same plan starts when the running one ends), the SIGNAL_PURCHASE posting and the audit
 * row. The user comes from the session and the mode from the active account. A REAL account needs Simulation mode.
 */
export async function purchaseSignal(db: PrismaClient, input: PurchaseSignalInput): Promise<{ purchase: SignalPurchase; replayed: boolean }> {
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key);
  if (replay) return { purchase: replay, replayed: true };
  assertPlatformProductAllowed(input.mode);

  const plan = await db.signalPlan.findUnique({ where: { id: input.planId } });
  if (!plan || !plan.enabled) throw new ValidationError("That signal is not available");
  const usd = await getAsset(db, "USD");
  const price = parseAmount(plan.priceUsd.toFixed(), usd.scale);
  const now = input.now ?? new Date();
  const accountId = (await ensureTradingAccounts(db, input.userId))[input.mode];

  try {
    const purchase = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`signal:${accountId}`}, 0))`;
      const running = await tx.signalPurchase.findFirst({
        where: { accountId, planId: plan.id, endsAt: { gt: now } },
        orderBy: { endsAt: "desc" },
        select: { endsAt: true },
      });
      const startsAt = running && running.endsAt > now ? running.endsAt : now;
      const endsAt = new Date(startsAt.getTime() + plan.durationDays * DAY_MS);
      const row = await tx.signalPurchase.create({
        data: {
          reference: newCode("SIG"), userId: input.userId, accountId, planId: plan.id, priceUsd: price,
          strength: plan.strength, startsAt, endsAt, idempotencyKey: key,
        },
      });
      await post(tx, {
        legs: [{ accountId, symbol: "USD", bucket: "AVAILABLE", amount: dec(price).neg() }],
        type: "SIGNAL_PURCHASE",
        actorId: input.userId,
        reason: `Signal ${plan.name}`,
        reference: row.reference,
        idempotencyKey: `signal:${row.id}`,
      });
      await writeAudit(tx, {
        actorId: input.userId, action: "signal.purchase", targetType: "SignalPurchase", targetId: row.id, userId: input.userId,
        meta: { plan: plan.name, planId: plan.id, mode: input.mode, priceUsd: price.toFixed(), strength: plan.strength, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
      });
      return row;
    }, TX);
    return { purchase, replayed: false };
  } catch (error) {
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key);
      if (winner) return { purchase: winner, replayed: true };
    }
    throw error;
  }
}
