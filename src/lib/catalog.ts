import type { Asset, PrismaClient } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit";
import { requirePositive, type Amount } from "@/lib/ledger/decimal";
import { NotFoundError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";

export async function getAsset(db: Db, symbol: string): Promise<Asset> {
  const asset = await db.asset.findUnique({ where: { symbol } });
  if (!asset) throw new NotFoundError(`Unknown asset ${symbol}`);
  return asset;
}

/** Admin only. Sets a manual USD price; the live feed (sub-project 4) will use priceSource FEED. */
export async function setAssetPrice(
  db: PrismaClient,
  input: { actorId: string; symbol: string; priceUsd: Amount },
): Promise<Asset> {
  await assertAdmin(db, input.actorId);
  const price = requirePositive(input.priceUsd);
  return db.$transaction(async (tx) => {
    const before = await getAsset(tx, input.symbol);
    const updated = await tx.asset.update({
      where: { id: before.id },
      data: { priceUsd: price, priceSource: "MANUAL", priceUpdatedAt: new Date() },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "asset.price_set",
      targetType: "Asset",
      targetId: before.id,
      meta: { symbol: input.symbol, from: before.priceUsd.toFixed(), to: price.toFixed() },
    });
    return updated;
  });
}
