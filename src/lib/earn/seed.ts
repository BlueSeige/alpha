import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { EarnCycle, EarnKind } from "@/generated/prisma/enums";

type Seed = {
  kind: EarnKind;
  name: string;
  description: string;
  symbol: string;
  roiPct: string;
  termDays: number | null;
  cycle: EarnCycle;
  minAmount: string;
  maxAmount: string | null;
  hashrateGhsPerUnit?: string;
  strategy?: string;
  location?: string;
  totalUnits?: number;
  profile?: Prisma.InputJsonValue;
};

/** Original placeholder products, two per kind. Names, figures and places are invented for demonstration. */
const SEEDS: Seed[] = [
  { kind: "STAKE", name: "Ember ETH Pool", description: "A 30-day ETH pool with a fixed return.", symbol: "ETH", roiPct: "4.5", termDays: 30, cycle: "DAILY", minAmount: "0.5", maxAmount: "20" },
  { kind: "STAKE", name: "Steady USDT Pool", description: "A 14-day USDT pool with a fixed return.", symbol: "USDT", roiPct: "2.8", termDays: 14, cycle: "DAILY", minAmount: "100", maxAmount: "50000" },
  { kind: "MINING", name: "Orbit Miner", description: "A 90-day BTC mining contract.", symbol: "BTC", roiPct: "18", termDays: 90, cycle: "DAILY", minAmount: "0.01", maxAmount: "5", hashrateGhsPerUnit: "1200000" },
  { kind: "MINING", name: "Delta Hash", description: "A 60-day LTC mining contract.", symbol: "LTC", roiPct: "12", termDays: 60, cycle: "DAILY", minAmount: "5", maxAmount: "500", hashrateGhsPerUnit: "800" },
  { kind: "REAL_ESTATE", name: "Harbor Logistics Park", description: "A warehouse and distribution site (placeholder project).", symbol: "USD", roiPct: "12", termDays: 180, cycle: "MONTHLY", minAmount: "500", maxAmount: "50000", strategy: "Fixed income", location: "Example Harbor", totalUnits: 400 },
  { kind: "REAL_ESTATE", name: "Maple Court Apartments", description: "A residential block let to long-term tenants (placeholder project).", symbol: "USD", roiPct: "8.5", termDays: 120, cycle: "MONTHLY", minAmount: "250", maxAmount: null, strategy: "Rental income", location: "Example Heights", totalUnits: 600 },
  { kind: "COPY", name: "Expert Alpha", description: "A placeholder expert profile.", symbol: "USD", roiPct: "0", termDays: null, cycle: "DAILY", minAmount: "100", maxAmount: null, profile: { handle: "@alpha", followers: 1200, winRatePct: 68, profitSharePct: 15, wins: 41, losses: 19, trades: 60 } },
  { kind: "COPY", name: "Expert Beta", description: "A placeholder expert profile.", symbol: "USD", roiPct: "0", termDays: null, cycle: "DAILY", minAmount: "250", maxAmount: null, profile: { handle: "@beta", followers: 640, winRatePct: 59, profitSharePct: 20, wins: 33, losses: 23, trades: 56 } },
];

/** Adds the placeholder products that are missing (matched by kind and name). Safe to run again; existing products are left alone. */
export async function seedEarnProducts(db: PrismaClient): Promise<{ created: number; existing: number }> {
  let created = 0;
  let existing = 0;
  for (const [index, seed] of SEEDS.entries()) {
    const asset = await db.asset.findUnique({ where: { symbol: seed.symbol } });
    if (!asset) throw new Error(`Asset ${seed.symbol} is missing. Run pnpm db:seed first.`);
    if (await db.earnProduct.findFirst({ where: { kind: seed.kind, name: seed.name }, select: { id: true } })) {
      existing += 1;
      continue;
    }
    await db.earnProduct.create({
      data: {
        kind: seed.kind, name: seed.name, description: seed.description, assetId: asset.id, roiPct: seed.roiPct, termDays: seed.termDays,
        cycle: seed.cycle, minAmount: seed.minAmount, maxAmount: seed.maxAmount, sortOrder: index, hashrateGhsPerUnit: seed.hashrateGhsPerUnit,
        strategy: seed.strategy, location: seed.location, totalUnits: seed.totalUnits, profile: seed.profile,
      },
    });
    created += 1;
  }
  return { created, existing };
}
