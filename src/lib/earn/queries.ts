import type { Prisma } from "@/generated/prisma/client";
import type { EarnCycle, EarnKind, EarnPositionStatus } from "@/generated/prisma/enums";
import { ensureTradingAccounts } from "@/lib/accounts";
import { artKeyOf, imageIdOf } from "@/lib/earn/art";
import { accruedSoFar, computeYield } from "@/lib/earn/rules";
import { dec, ZERO } from "@/lib/ledger/decimal";
import type { Db } from "@/lib/ledger/types";
import type { AccountMode } from "@/lib/mode";

/** What a COPY product's `profile` JSON holds. Every figure is entered by an administrator. */
export type CopyProfile = { handle: string; followers: number; winRatePct: number; profitSharePct: number; wins: number; losses: number; trades: number };

export type ProductRow = {
  id: string;
  kind: EarnKind;
  name: string;
  description: string;
  assetSymbol: string;
  assetName: string;
  assetScale: number;
  roiPct: string;
  termDays: number | null;
  cycle: EarnCycle;
  minAmount: string;
  maxAmount: string | null;
  enabled: boolean;
  sortOrder: number;
  hashrateGhsPerUnit: string | null;
  strategy: string | null;
  location: string | null;
  /** COPY only. */
  profile: CopyProfile | null;
  /** The artwork an administrator chose (stored in the profile JSON), or null for the automatic pick. */
  art: string | null;
  /** The picture an administrator uploaded (served at /api/earn/image/<id>); it wins over `art`. */
  imageId: string | null;
  /** REAL_ESTATE only: shares on offer (null = no cap) and shares sold. One share costs `minAmount`. */
  totalUnits: number | null;
  unitsSold: number;
};

type ProductWithAsset = Prisma.EarnProductGetPayload<{ include: { asset: true } }>;

export function toProfile(value: Prisma.JsonValue | null): CopyProfile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const num = (key: string) => (typeof v[key] === "number" && Number.isFinite(v[key]) ? (v[key] as number) : 0);
  return {
    handle: typeof v.handle === "string" ? v.handle : "", followers: num("followers"), winRatePct: num("winRatePct"),
    profitSharePct: num("profitSharePct"), wins: num("wins"), losses: num("losses"), trades: num("trades"),
  };
}

export const toProductRow = (p: ProductWithAsset): ProductRow => ({
  id: p.id, kind: p.kind, name: p.name, description: p.description, assetSymbol: p.asset.symbol, assetName: p.asset.name,
  assetScale: p.asset.scale, roiPct: p.roiPct.toFixed(), termDays: p.termDays, cycle: p.cycle, minAmount: p.minAmount.toFixed(),
  maxAmount: p.maxAmount?.toFixed() ?? null, enabled: p.enabled, sortOrder: p.sortOrder,
  hashrateGhsPerUnit: p.hashrateGhsPerUnit?.toFixed() ?? null, strategy: p.strategy, location: p.location, profile: p.kind === "COPY" ? toProfile(p.profile) : null, art: artKeyOf(p.profile), imageId: imageIdOf(p.profile),
  totalUnits: p.totalUnits, unitsSold: p.unitsSold,
});

/** Products of one kind in display order. Disabled ones are for the admin screens (and the Closed tab of real estate). */
export async function listProducts(db: Db, kind: EarnKind, opts: { includeDisabled?: boolean } = {}): Promise<ProductRow[]> {
  const rows = await db.earnProduct.findMany({
    where: { kind, ...(opts.includeDisabled ? {} : { enabled: true }) },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    include: { asset: true },
  });
  return rows.map(toProductRow);
}

export type PositionRow = {
  id: string;
  reference: string;
  kind: EarnKind;
  productId: string;
  productName: string;
  /** The artwork the administrator chose for the product, or null. */
  productArt: string | null;
  /** The uploaded picture of the product, or null. */
  productImageId: string | null;
  assetSymbol: string;
  principal: string;
  /** REAL_ESTATE only: the shares bought. */
  units: number | null;
  roiPct: string;
  termDays: number | null;
  startedAt: Date;
  maturesAt: Date | null;
  status: EarnPositionStatus;
  closedAt: Date | null;
  closedByAdmin: boolean;
  payout: string | null;
  pnl: string | null;
  /** The return earned so far, pro rata by time. Display only. */
  accrued: string;
  /** The full return paid at maturity. */
  expectedYield: string;
};

type PositionWithRefs = Prisma.EarnPositionGetPayload<{ include: { asset: true; product: true } }>;

export function toPositionRow(row: PositionWithRefs, now: Date): PositionRow {
  const accrued = row.status === "ACTIVE" ? accruedSoFar(row, now, row.asset.scale) : dec(row.pnl ?? 0);
  const expected = computeYield(row.principal, row.roiPct, row.asset.scale);
  return {
    id: row.id, reference: row.reference, kind: row.kind, productId: row.productId, productName: row.product.name, productArt: artKeyOf(row.product.profile), productImageId: imageIdOf(row.product.profile), assetSymbol: row.asset.symbol,
    principal: row.principal.toFixed(), units: row.units, roiPct: row.roiPct.toFixed(), termDays: row.termDays, startedAt: row.startedAt, maturesAt: row.maturesAt,
    status: row.status, closedAt: row.closedAt, closedByAdmin: row.closedBy !== null, payout: row.payout?.toFixed() ?? null,
    pnl: row.pnl?.toFixed() ?? null, accrued: accrued.toFixed(), expectedYield: expected.toFixed(),
  };
}

/** The user's positions of one kind on the active account, newest first. */
export async function listMyPositions(db: Db, userId: string, mode: AccountMode, kind: EarnKind, now: Date = new Date()): Promise<PositionRow[]> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const rows = await db.earnPosition.findMany({
    where: { accountId, kind },
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    take: 200,
    include: { asset: true, product: true },
  });
  return rows.map((row) => toPositionRow(row, now));
}

export type EarnSummary = {
  totalCount: number;
  activeCount: number;
  closedCount: number;
  /** USD value of the principals, at the assets' current indicative prices. */
  totalUsd: string;
  activeUsd: string;
  closedUsd: string;
  /** Mining only: the sum of principal x GH/s per unit over active positions. */
  totalHashrateGhs: string;
};

/** The header figures of a kind's page, for the active account. */
export async function earnSummary(db: Db, userId: string, mode: AccountMode, kind: EarnKind): Promise<EarnSummary> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const rows = await db.earnPosition.findMany({
    where: { accountId, kind },
    select: { status: true, principal: true, asset: { select: { priceUsd: true } }, product: { select: { hashrateGhsPerUnit: true } } },
  });
  let activeUsd = ZERO;
  let closedUsd = ZERO;
  let hashrate = ZERO;
  let activeCount = 0;
  for (const row of rows) {
    const usd = dec(row.principal).times(row.asset.priceUsd);
    if (row.status === "ACTIVE") {
      activeCount += 1;
      activeUsd = activeUsd.plus(usd);
      if (row.product.hashrateGhsPerUnit) hashrate = hashrate.plus(dec(row.principal).times(row.product.hashrateGhsPerUnit));
    } else {
      closedUsd = closedUsd.plus(usd);
    }
  }
  return {
    totalCount: rows.length, activeCount, closedCount: rows.length - activeCount, totalUsd: activeUsd.plus(closedUsd).toFixed(),
    activeUsd: activeUsd.toFixed(), closedUsd: closedUsd.toFixed(), totalHashrateGhs: hashrate.toDecimalPlaces(2).toFixed(),
  };
}
