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
  profile?: Record<string, Prisma.InputJsonValue>;
  /** The picture (a key from `lib/earn/art`), stored in the profile JSON. */
  imageKey?: string;
};

/** Original placeholder products, two per kind. Names, figures and places are invented for demonstration. */
const SEEDS: Seed[] = [
  { kind: "STAKE", name: "Ember ETH Pool", description: "A 30-day ETH pool with a fixed return.", symbol: "ETH", roiPct: "4.5", termDays: 30, cycle: "DAILY", minAmount: "0.5", maxAmount: "20" },
  { kind: "STAKE", name: "Steady USDT Pool", description: "A 14-day USDT pool with a fixed return.", symbol: "USDT", roiPct: "2.8", termDays: 14, cycle: "DAILY", minAmount: "100", maxAmount: "50000" },
  { kind: "MINING", name: "Orbit Miner", description: "A 90-day BTC mining contract.", symbol: "BTC", roiPct: "18", termDays: 90, cycle: "DAILY", minAmount: "0.01", maxAmount: "5", hashrateGhsPerUnit: "1200000" },
  { kind: "MINING", name: "Delta Hash", description: "A 60-day LTC mining contract.", symbol: "LTC", roiPct: "12", termDays: 60, cycle: "DAILY", minAmount: "5", maxAmount: "500", hashrateGhsPerUnit: "800" },
  { kind: "REAL_ESTATE", name: "Harbor Logistics Park", description: "A warehouse and distribution site (placeholder project).", symbol: "USD", roiPct: "12", termDays: 180, cycle: "MONTHLY", minAmount: "500", maxAmount: "50000", strategy: "Fixed income", location: "Example Harbor", totalUnits: 400, imageKey: "harbor-dawn" },
  { kind: "REAL_ESTATE", name: "Maple Court Apartments", description: "A residential block let to long-term tenants (placeholder project).", symbol: "USD", roiPct: "8.5", termDays: 120, cycle: "MONTHLY", minAmount: "250", maxAmount: null, strategy: "Rental income", location: "Example Heights", totalUnits: 600, imageKey: "apartments-day" },
  { kind: "REAL_ESTATE", name: "Lakeside Villas", description: "A small gated villa community with a shared pool (placeholder project).", symbol: "USD", roiPct: "10", termDays: 150, cycle: "MONTHLY", minAmount: "400", maxAmount: "40000", strategy: "Rental income", location: "Example Shore", totalUnits: 250, imageKey: "villa-dusk" },
  { kind: "REAL_ESTATE", name: "Central Square Offices", description: "Glass office towers let to long-term business tenants (placeholder project).", symbol: "USD", roiPct: "9", termDays: 210, cycle: "MONTHLY", minAmount: "600", maxAmount: null, strategy: "Fixed income", location: "Example Centre", totalUnits: 500, imageKey: "offices-day" },
  { kind: "REAL_ESTATE", name: "Northgate Distribution Hub", description: "A modern warehouse leased to a freight operator (placeholder project).", symbol: "USD", roiPct: "11", termDays: 240, cycle: "MONTHLY", minAmount: "350", maxAmount: "60000", strategy: "Fixed income", location: "Example Junction", totalUnits: 800, imageKey: "warehouse-day" },
  { kind: "REAL_ESTATE", name: "Skyline Residences", description: "Residential towers with a city view (placeholder project).", symbol: "USD", roiPct: "7.5", termDays: 90, cycle: "MONTHLY", minAmount: "300", maxAmount: null, strategy: "Capital growth", location: "Example Downtown", totalUnits: 700, imageKey: "skyline-night" },
  { kind: "REAL_ESTATE", name: "Marina Point", description: "Waterfront apartments beside a small marina (placeholder project).", symbol: "USD", roiPct: "9.5", termDays: 180, cycle: "MONTHLY", minAmount: "450", maxAmount: "45000", strategy: "Rental income", location: "Example Bay", totalUnits: 300, imageKey: "waterfront-sunset" },
  { kind: "COPY", name: "Expert Alpha", description: "A placeholder expert profile.", symbol: "USD", roiPct: "0", termDays: null, cycle: "DAILY", minAmount: "100", maxAmount: null, profile: { handle: "@alpha", followers: 1200, winRatePct: 68, profitSharePct: 15, wins: 41, losses: 19, trades: 60 }, imageKey: "amber" },
  { kind: "COPY", name: "Expert Beta", description: "A placeholder expert profile.", symbol: "USD", roiPct: "0", termDays: null, cycle: "DAILY", minAmount: "250", maxAmount: null, profile: { handle: "@beta", followers: 640, winRatePct: 59, profitSharePct: 20, wins: 33, losses: 23, trades: 56 }, imageKey: "indigo" },
  { kind: "COPY", name: "Expert Gamma", description: "A placeholder expert profile.", symbol: "USD", roiPct: "0", termDays: null, cycle: "DAILY", minAmount: "150", maxAmount: null, profile: { handle: "@gamma", followers: 2100, winRatePct: 72, profitSharePct: 12, wins: 58, losses: 22, trades: 80 }, imageKey: "olive" },
  { kind: "COPY", name: "Expert Delta", description: "A placeholder expert profile.", symbol: "USD", roiPct: "0", termDays: null, cycle: "DAILY", minAmount: "500", maxAmount: null, profile: { handle: "@delta", followers: 380, winRatePct: 55, profitSharePct: 25, wins: 22, losses: 18, trades: 40 }, imageKey: "coral" },
  { kind: "COPY", name: "Expert Epsilon", description: "A placeholder expert profile.", symbol: "USD", roiPct: "0", termDays: null, cycle: "DAILY", minAmount: "200", maxAmount: null, profile: { handle: "@epsilon", followers: 950, winRatePct: 63, profitSharePct: 18, wins: 37, losses: 22, trades: 59 }, imageKey: "slate" },
  { kind: "COPY", name: "Expert Zeta", description: "A placeholder expert profile.", symbol: "USD", roiPct: "0", termDays: null, cycle: "DAILY", minAmount: "100", maxAmount: null, profile: { handle: "@zeta", followers: 4300, winRatePct: 77, profitSharePct: 10, wins: 92, losses: 28, trades: 120 }, imageKey: "teal" },
  { kind: "COPY", name: "Expert Eta", description: "A placeholder expert profile.", symbol: "USD", roiPct: "0", termDays: null, cycle: "DAILY", minAmount: "300", maxAmount: null, profile: { handle: "@eta", followers: 710, winRatePct: 61, profitSharePct: 16, wins: 30, losses: 19, trades: 49 }, imageKey: "violet" },
];

/** The `profile` JSON of a seed: the expert figures (copy trading) and the chosen picture. */
const profileOf = (seed: Seed): Prisma.InputJsonValue | undefined =>
  seed.profile || seed.imageKey ? { ...(seed.profile ?? {}), ...(seed.imageKey ? { imageKey: seed.imageKey } : {}) } : undefined;

/** Adds the placeholder products that are missing (matched by kind and name). Safe to run again; an existing product only gets its picture if it has none. */
export async function seedEarnProducts(db: PrismaClient): Promise<{ created: number; existing: number }> {
  let created = 0;
  let existing = 0;
  for (const [index, seed] of SEEDS.entries()) {
    const asset = await db.asset.findUnique({ where: { symbol: seed.symbol } });
    if (!asset) throw new Error(`Asset ${seed.symbol} is missing. Run pnpm db:seed first.`);
    const found = await db.earnProduct.findFirst({ where: { kind: seed.kind, name: seed.name }, select: { id: true, profile: true } });
    if (found) {
      existing += 1;
      const old = found.profile && typeof found.profile === "object" && !Array.isArray(found.profile) ? (found.profile as Record<string, Prisma.InputJsonValue>) : null;
      if (seed.imageKey && !old?.imageKey) await db.earnProduct.update({ where: { id: found.id }, data: { profile: { ...(old ?? {}), imageKey: seed.imageKey } } });
      continue;
    }
    await db.earnProduct.create({
      data: {
        kind: seed.kind, name: seed.name, description: seed.description, assetId: asset.id, roiPct: seed.roiPct, termDays: seed.termDays,
        cycle: seed.cycle, minAmount: seed.minAmount, maxAmount: seed.maxAmount, sortOrder: index, hashrateGhsPerUnit: seed.hashrateGhsPerUnit,
        strategy: seed.strategy, location: seed.location, totalUnits: seed.totalUnits, profile: profileOf(seed),
      },
    });
    created += 1;
  }
  return { created, existing };
}
