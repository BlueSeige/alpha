import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { dec, parseAmount, requirePositive, ZERO } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { loadGroupByKey, post, runInTx, type PostResult } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import type { AccountMode } from "@/lib/mode";
import { requireKey } from "@/lib/transfers/request";

const VAULT_TYPES = ["VAULT_LOCK", "VAULT_UNLOCK"] as const;
export const OVER_VAULT = "More than you hold in cold storage";

export type VaultHolding = {
  symbol: string;
  name: string;
  scale: number;
  amount: Prisma.Decimal;
  priceUsd: Prisma.Decimal;
  valueUsd: Prisma.Decimal;
};

/** What the account holds in cold storage: the sum of the LOCKED legs of VAULT_LOCK and VAULT_UNLOCK per asset, positive amounts only. */
export async function vaultHoldings(db: Db, accountId: string): Promise<VaultHolding[]> {
  const sums = await db.ledgerEntry.groupBy({
    by: ["assetId"],
    where: { accountId, bucket: "LOCKED", type: { in: [...VAULT_TYPES] } },
    _sum: { amount: true },
  });
  const held = sums.filter((row) => row._sum.amount && row._sum.amount.gt(0));
  if (held.length === 0) return [];
  const assets = await db.asset.findMany({ where: { id: { in: held.map((row) => row.assetId) } } });
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return held
    .flatMap((row) => {
      const asset = byId.get(row.assetId);
      if (!asset) return [];
      const amount = row._sum.amount ?? ZERO;
      return [{ symbol: asset.symbol, name: asset.name, scale: asset.scale, amount, priceUsd: asset.priceUsd, valueUsd: amount.times(asset.priceUsd) }];
    })
    .sort((a, b) => b.valueUsd.comparedTo(a.valueUsd) || a.symbol.localeCompare(b.symbol));
}

/** The vault amount of one asset in one account. */
async function vaultAmount(db: Db, accountId: string, assetId: string): Promise<Prisma.Decimal> {
  const sum = await db.ledgerEntry.aggregate({
    where: { accountId, assetId, bucket: "LOCKED", type: { in: [...VAULT_TYPES] } },
    _sum: { amount: true },
  });
  return sum._sum.amount ?? ZERO;
}

export type VaultInput = { userId: string; mode: AccountMode; symbol: string; amount: string; idempotencyKey: string };

async function prepare(db: PrismaClient, input: VaultInput) {
  const key = requireKey(input.idempotencyKey);
  const symbol = input.symbol.trim().toUpperCase();
  if (!symbol) throw new ValidationError("Choose an asset");
  const asset = await getAsset(db, symbol);
  if (!asset.enabled) throw new ValidationError(`${asset.symbol} is not available`);
  const amount = parseAmount(requirePositive(input.amount.trim()), asset.scale);
  if (!amount.gt(0)) throw new ValidationError("That amount is too small");
  const accountId = (await ensureTradingAccounts(db, input.userId))[input.mode];
  return { key, asset, amount, accountId };
}

/**
 * Moves available funds into cold storage: one VAULT_LOCK posting (AVAILABLE down, LOCKED up) and its audit row in one transaction.
 * The vault total is derived from the ledger. Works on both accounts. A replayed key hands back the first posting.
 */
export async function addToVault(db: PrismaClient, input: VaultInput): Promise<PostResult> {
  const { key, asset, amount, accountId } = await prepare(db, input);
  const legs = [
    { accountId, symbol: asset.symbol, bucket: "AVAILABLE" as const, amount: amount.neg() },
    { accountId, symbol: asset.symbol, bucket: "LOCKED" as const, amount },
  ];
  const idempotencyKey = `vault:${key}`;
  return runInTx(db, idempotencyKey, async (tx) => {
    const result = await post(tx, {
      legs,
      type: "VAULT_LOCK",
      actorId: input.userId,
      reason: `Moved ${asset.symbol} to cold storage`,
      idempotencyKey,
    });
    if (!result.replayed) {
      await writeAudit(tx, {
        actorId: input.userId, action: "vault.lock", targetType: "Asset", targetId: asset.id, userId: input.userId,
        meta: { symbol: asset.symbol, amount: amount.toFixed(), mode: input.mode },
      });
    }
    return result;
  }, { type: "VAULT_LOCK", legs, exact: true });
}

/**
 * Moves cold-storage funds back to the available balance. Takes the advisory lock `vault:<accountId>`, checks the amount against the
 * derived vault total (replays are recognised first, so a repeat is not measured against the already reduced total), then posts
 * VAULT_UNLOCK. Never blocked by a plan, KYC state or restriction: the user's own funds.
 */
export async function removeFromVault(db: PrismaClient, input: VaultInput): Promise<PostResult> {
  const { key, asset, amount, accountId } = await prepare(db, input);
  const idempotencyKey = `unvault:${key}`;
  const legs = [
    { accountId, symbol: asset.symbol, bucket: "LOCKED" as const, amount: amount.neg() },
    { accountId, symbol: asset.symbol, bucket: "AVAILABLE" as const, amount },
  ];
  return runInTx(db, idempotencyKey, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`vault:${accountId}`}, 0))`;
    if (!(await loadGroupByKey(tx, idempotencyKey))) {
      if (dec(amount).gt(await vaultAmount(tx, accountId, asset.id))) throw new ValidationError(OVER_VAULT);
    }
    const result = await post(tx, {
      legs,
      type: "VAULT_UNLOCK",
      actorId: input.userId,
      reason: `Moved ${asset.symbol} from cold storage`,
      idempotencyKey,
    });
    if (!result.replayed) {
      await writeAudit(tx, {
        actorId: input.userId, action: "vault.unlock", targetType: "Asset", targetId: asset.id, userId: input.userId,
        meta: { symbol: asset.symbol, amount: amount.toFixed(), mode: input.mode },
      });
    }
    return result;
  }, { type: "VAULT_UNLOCK", legs, exact: true });
}
