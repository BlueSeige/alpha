import type { PrismaClient } from "@/generated/prisma/client";
import { CATALOG } from "../../prisma/data/assets";

/** Upserts the reference catalog. Existing prices are left alone so an admin's manual prices survive a re-seed. */
export async function seedCatalog(db: PrismaClient): Promise<number> {
  await db.$transaction(
    CATALOG.map((asset, index) =>
      db.asset.upsert({
        where: { symbol: asset.symbol },
        create: { ...asset, priceSource: "SEED", sortOrder: index },
        update: { name: asset.name, kind: asset.kind, scale: asset.scale, sortOrder: index },
      }),
    ),
  );
  return CATALOG.length;
}
