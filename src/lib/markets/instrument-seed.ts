import type { PrismaClient } from "@/generated/prisma/client";
import { INSTRUMENTS, type InstrumentEntry } from "../../../prisma/data/instruments";

/**
 * Upserts the instrument list after the asset catalog. Never touches `enabled` (an admin switch) or prices.
 * An instrument that is no longer listed is made untradable rather than deleted, because trades may reference it.
 * `sortOrder` is overwritten on every run: the list order is the display order (there is no admin ordering screen).
 */
export async function seedInstruments(db: PrismaClient, entries: InstrumentEntry[] = INSTRUMENTS): Promise<number> {
  const assets = await db.asset.findMany({ select: { id: true, symbol: true } });
  const assetId = new Map(assets.map((asset) => [asset.symbol, asset.id]));
  for (const entry of entries) {
    if (entry.assetSymbol && !assetId.has(entry.assetSymbol)) {
      throw new Error(`Instrument ${entry.symbol} needs catalog asset ${entry.assetSymbol}, which is missing: seed the asset catalog first`);
    }
  }
  await db.$transaction([
    ...entries.map((entry, index) => {
      const data = {
        name: entry.name,
        category: entry.category,
        assetId: entry.assetSymbol ? assetId.get(entry.assetSymbol)! : null,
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
