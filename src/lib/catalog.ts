import type { Asset } from "@/generated/prisma/client";
import { NotFoundError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

export async function getAsset(db: Db, symbol: string): Promise<Asset> {
  const asset = await db.asset.findUnique({ where: { symbol } });
  if (!asset) throw new NotFoundError(`Unknown asset ${symbol}`);
  return asset;
}
