import type { PrismaClient } from "@/generated/prisma/client";
import { INSTRUMENTS, type InstrumentEntry } from "../../../prisma/data/instruments";

/**
 * Upserts the instrument list after the asset catalog. Never touches `enabled` (an admin switch) or prices.
 * An instrument that is no longer listed is made untradable rather than deleted, because trades may reference it.
 */
export async function seedInstruments(db: PrismaClient, entries: InstrumentEntry[] = INSTRUMENTS): Promise<number> {
  const assets = await db.asset.findMany({ select: { id: true, symbol: true } });
  const assetId = new Map(assets.map((asset) => [asset.symbol, asset.id]));
  await db.$transaction([
    ...entries.map((entry, index) => {
      const data = {
        name: entry.name,
        category: entry.category,
        assetId: entry.assetSymbol ? (assetId.get(entry.assetSymbol) ?? null) : null,
        feedSymbol: entry.feedSymbol,
        invert: entry.invert,
        tradable: entry.feedSymbol !== null && entry.category !== "STOCK",
        sortOrder: index,
      };
      return db.instrument.upsert({ where: { symbol: entry.symbol }, create: { symbol: entry.symbol, ...data }, update: data });
    }),
    db.instrument.updateMany({ where: { symbol: { notIn: entries.map((entry) => entry.symbol) } }, data: { tradable: false } }),
  ]);
  return entries.length;
}
