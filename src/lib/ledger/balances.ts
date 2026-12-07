import { Prisma } from "@/generated/prisma/client";
import type { AssetKind } from "@/generated/prisma/enums";
import { ZERO } from "@/lib/ledger/decimal";
import type { Db } from "@/lib/ledger/types";

export type Holding = {
  symbol: string;
  name: string;
  kind: AssetKind;
  scale: number;
  available: Prisma.Decimal;
  locked: Prisma.Decimal;
  total: Prisma.Decimal;
  priceUsd: Prisma.Decimal;
  valueUsd: Prisma.Decimal;
};

/** Non-zero holdings of an account, valued at current prices, largest first. */
export async function getBalances(db: Db, accountId: string): Promise<Holding[]> {
  const rows = await db.balance.findMany({ where: { accountId }, include: { asset: true } });
  const byAsset = new Map<string, Holding>();
  for (const row of rows) {
    const existing = byAsset.get(row.assetId) ?? {
      symbol: row.asset.symbol,
      name: row.asset.name,
      kind: row.asset.kind,
      scale: row.asset.scale,
      available: ZERO,
      locked: ZERO,
      total: ZERO,
      priceUsd: row.asset.priceUsd,
      valueUsd: ZERO,
    };
    if (row.bucket === "AVAILABLE") existing.available = row.amount;
    else existing.locked = row.amount;
    existing.total = existing.available.plus(existing.locked);
    existing.valueUsd = existing.total.times(existing.priceUsd);
    byAsset.set(row.assetId, existing);
  }
  return [...byAsset.values()]
    .filter((holding) => !holding.total.isZero())
    .sort((a, b) => b.valueUsd.comparedTo(a.valueUsd));
}

export async function getTotalValueUsd(db: Db, accountId: string): Promise<Prisma.Decimal> {
  const holdings = await getBalances(db, accountId);
  return holdings.reduce((sum, holding) => sum.plus(holding.valueUsd), ZERO);
}

/** The AVAILABLE amount of one asset in an account (zero when there is no row). */
export async function availableOf(db: Db, accountId: string, symbol: string): Promise<Prisma.Decimal> {
  const row = await db.balance.findFirst({ where: { accountId, bucket: "AVAILABLE", asset: { symbol } }, select: { amount: true } });
  return row?.amount ?? ZERO;
}
