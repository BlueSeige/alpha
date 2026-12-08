import type { PrismaClient } from "@/generated/prisma/client";
import type { EarnKind } from "@/generated/prisma/enums";
import { dec, ZERO } from "@/lib/ledger/decimal";
import { assertAdmin } from "@/lib/ledger/guard";

const DAY_MS = 24 * 60 * 60 * 1000;
const EARN_KINDS: EarnKind[] = ["STAKE", "MINING", "REAL_ESTATE", "COPY"];
const VAULT_TYPES = ["VAULT_LOCK", "VAULT_UNLOCK"] as const;

export type Analytics = {
  users: { total: number; newLast7Days: number; verified: number; pendingKyc: number; suspended: number };
  /** Completed deposits and withdrawals (always REAL money), at the USD value recorded when each was decided. */
  transfers: { deposits: { count: number; usd: string }; withdrawals: { count: number; usd: string }; pendingDeposits: number; pendingWithdrawals: number };
  trades: { open: number; openReal: number; closed: number };
  /** Active earn positions: the count across every account, and the USD value of the principal on REAL accounts. */
  earn: { kind: EarnKind; active: number; realUsd: string }[];
  prime: number;
  cards: { active: number; frozen: number; requested: number };
  signalPurchases: { count: number; realUsd: string };
  /** USD value of the cold storage held on REAL accounts. */
  coldStorageUsd: string;
  generatedAt: Date;
};

/** The numbers on /manage/analytics. Read-only; admin only. Every figure is computed from the database on each call. */
export async function loadAnalytics(db: PrismaClient, actorId: string, now: Date = new Date()): Promise<Analytics> {
  await assertAdmin(db, actorId);
  const since = new Date(now.getTime() - 7 * DAY_MS);

  const [users, newUsers, verified, pendingKyc, suspended, transferSums, pendingTransfers, openTrades, openReal, closedTrades, earnCounts, earnPrincipal, prime, cardCounts, signalCount, signalSum, vaultSums] =
    await Promise.all([
      db.user.count(),
      db.user.count({ where: { createdAt: { gte: since } } }),
      db.user.count({ where: { verificationStatus: "VERIFIED" } }),
      db.kycSubmission.count({ where: { status: "PENDING" } }),
      db.user.count({ where: { suspendedAt: { not: null } } }),
      db.transfer.groupBy({ by: ["kind"], where: { status: "COMPLETED" }, _count: { _all: true }, _sum: { usdValue: true } }),
      db.transfer.groupBy({ by: ["kind"], where: { status: "PENDING" }, _count: { _all: true } }),
      db.trade.count({ where: { status: "OPEN" } }),
      db.trade.count({ where: { status: "OPEN", account: { mode: "REAL" } } }),
      db.trade.count({ where: { status: "CLOSED" } }),
      db.earnPosition.groupBy({ by: ["kind"], where: { status: "ACTIVE" }, _count: { _all: true } }),
      db.earnPosition.groupBy({ by: ["kind", "assetId"], where: { status: "ACTIVE", account: { mode: "REAL" } }, _sum: { principal: true } }),
      db.user.count({ where: { plan: "PRIME", OR: [{ planExpiresAt: null }, { planExpiresAt: { gt: now } }] } }),
      db.card.groupBy({ by: ["status"], _count: { _all: true } }),
      db.signalPurchase.count(),
      db.signalPurchase.aggregate({ where: { account: { mode: "REAL" } }, _sum: { priceUsd: true } }),
      db.ledgerEntry.groupBy({ by: ["assetId"], where: { bucket: "LOCKED", type: { in: [...VAULT_TYPES] }, account: { mode: "REAL" } }, _sum: { amount: true } }),
    ]);

  // Prices for every asset that holds earn principal or cold storage, in one read.
  const assetIds = [...new Set([...earnPrincipal.map((row) => row.assetId), ...vaultSums.map((row) => row.assetId)])];
  const assets = assetIds.length > 0 ? await db.asset.findMany({ where: { id: { in: assetIds } }, select: { id: true, priceUsd: true } }) : [];
  const price = new Map(assets.map((asset) => [asset.id, asset.priceUsd]));

  const transferOf = (kind: "DEPOSIT" | "WITHDRAWAL") => {
    const row = transferSums.find((r) => r.kind === kind);
    return { count: row?._count._all ?? 0, usd: dec(row?._sum.usdValue ?? 0).toFixed(2) };
  };
  const pendingOf = (kind: "DEPOSIT" | "WITHDRAWAL") => pendingTransfers.find((r) => r.kind === kind)?._count._all ?? 0;
  const cardOf = (status: string) => cardCounts.find((r) => r.status === status)?._count._all ?? 0;

  const earn = EARN_KINDS.map((kind) => {
    let usd = ZERO;
    for (const row of earnPrincipal) {
      if (row.kind === kind && row._sum.principal) usd = usd.plus(dec(row._sum.principal).times(price.get(row.assetId) ?? 0));
    }
    return { kind, active: earnCounts.find((r) => r.kind === kind)?._count._all ?? 0, realUsd: usd.toFixed(2) };
  });

  let cold = ZERO;
  for (const row of vaultSums) {
    // Same rule as the user's cold storage page: only a positive holding counts.
    if (row._sum.amount && row._sum.amount.gt(0)) cold = cold.plus(row._sum.amount.times(price.get(row.assetId) ?? 0));
  }

  return {
    users: { total: users, newLast7Days: newUsers, verified, pendingKyc, suspended },
    transfers: { deposits: transferOf("DEPOSIT"), withdrawals: transferOf("WITHDRAWAL"), pendingDeposits: pendingOf("DEPOSIT"), pendingWithdrawals: pendingOf("WITHDRAWAL") },
    trades: { open: openTrades, openReal, closed: closedTrades },
    earn,
    prime,
    cards: { active: cardOf("ACTIVE"), frozen: cardOf("FROZEN"), requested: cardOf("REQUESTED") },
    signalPurchases: { count: signalCount, realUsd: dec(signalSum._sum.priceUsd ?? 0).toFixed(2) },
    coldStorageUsd: cold.toFixed(2),
    generatedAt: now,
  };
}
