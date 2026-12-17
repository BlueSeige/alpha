import type { Prisma } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { toActivityRows, VISIBLE, type ActivityRow } from "@/lib/assets/view";
import { getBalances } from "@/lib/ledger/balances";
import { ZERO, dec } from "@/lib/ledger/decimal";
import { listEntries } from "@/lib/ledger/history";
import type { Db } from "@/lib/ledger/types";
import type { AccountMode } from "@/lib/mode";
import { activeSignal } from "@/lib/signals/queries";

export type TopAsset = { symbol: string; name: string; valueUsd: string; amount: string };
export type CategorySlice = { usd: string; pct: number };
export type DashboardData = {
  totalUsd: string;
  availableUsd: string;
  lockedUsd: string;
  topAssets: TopAsset[];
  categories: { crypto: CategorySlice; stocks: CategorySlice; fiat: CategorySlice; realEstate: CategorySlice };
  trading: { open: number; closed: number; wins: number; losses: number; winRatePct: number; progressPct: number; pnlUsd: string };
  signalStrength: { pct: number; planName: string } | null;
  activity: ActivityRow[];
};

const TOP_ASSETS = 5;
const ACTIVITY_ROWS = 5;

/** The principal of the account's ACTIVE real-estate positions (USD). */
async function realEstateUsd(db: Db, accountId: string): Promise<Prisma.Decimal> {
  const total = await db.earnPosition.aggregate({ where: { accountId, kind: "REAL_ESTATE", status: "ACTIVE" }, _sum: { principal: true } });
  return dec(total._sum.principal ?? 0);
}

/** Whole percentages that sum to 100 (largest remainder), or all zeros for an empty portfolio. */
export function wholePercentages(values: Prisma.Decimal[]): number[] {
  const total = values.reduce((sum, value) => sum.plus(value), ZERO);
  if (total.lte(0)) return values.map(() => 0);
  const exact = values.map((value) => dec(value).div(total).times(100));
  const floors = exact.map((value) => value.floor().toNumber());
  let left = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = exact.map((value, index) => ({ index, rest: value.minus(value.floor()) })).sort((a, b) => b.rest.comparedTo(a.rest) || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    floors[index] += 1;
    left -= 1;
  }
  return floors;
}

/** Everything the dashboard shows for the active account. Money is returned as decimal strings. */
export async function loadDashboard(db: Db, userId: string, mode: AccountMode, now: Date = new Date()): Promise<DashboardData> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const [holdings, realEstate, signal, open, closed, wins, losses, pnl, { entries }, profile] = await Promise.all([
    getBalances(db, accountId),
    realEstateUsd(db, accountId),
    activeSignal(db, accountId, now),
    db.trade.count({ where: { accountId, status: "OPEN" } }),
    db.trade.count({ where: { accountId, status: "CLOSED" } }),
    db.trade.count({ where: { accountId, status: "CLOSED", pnl: { gt: 0 } } }),
    db.trade.count({ where: { accountId, status: "CLOSED", pnl: { lt: 0 } } }),
    db.trade.aggregate({ where: { accountId, status: "CLOSED" }, _sum: { pnl: true } }),
    listEntries(db, accountId, { limit: ACTIVITY_ROWS * 4, types: VISIBLE }),
    db.user.findUnique({ where: { id: userId }, select: { tradingProgress: true } }),
  ]);

  const sum = (pick: (h: (typeof holdings)[number]) => Prisma.Decimal, filter: (h: (typeof holdings)[number]) => boolean = () => true) =>
    holdings.filter(filter).reduce((acc, h) => acc.plus(pick(h)), ZERO);
  const totalUsd = sum((h) => h.valueUsd);
  const availableUsd = sum((h) => h.available.times(h.priceUsd));
  const lockedUsd = sum((h) => h.locked.times(h.priceUsd));

  // Real-estate principal is locked in one of the fiat assets, so it is taken out of Fiat to avoid counting it twice.
  const crypto = sum((h) => h.valueUsd, (h) => h.kind === "CRYPTO");
  const stocks = sum((h) => h.valueUsd, (h) => h.kind === "STOCK");
  const fiatGross = sum((h) => h.valueUsd, (h) => h.kind === "FIAT");
  const realEstateShown = realEstate.gt(fiatGross) ? fiatGross : realEstate;
  const fiat = fiatGross.minus(realEstateShown);
  const [cryptoPct, stocksPct, fiatPct, realEstatePct] = wholePercentages([crypto, stocks, fiat, realEstateShown]);

  return {
    totalUsd: totalUsd.toFixed(),
    availableUsd: availableUsd.toFixed(),
    lockedUsd: lockedUsd.toFixed(),
    topAssets: holdings.slice(0, TOP_ASSETS).map((h) => ({ symbol: h.symbol, name: h.name, valueUsd: h.valueUsd.toFixed(), amount: h.total.toFixed() })),
    categories: {
      crypto: { usd: crypto.toFixed(), pct: cryptoPct },
      stocks: { usd: stocks.toFixed(), pct: stocksPct },
      fiat: { usd: fiat.toFixed(), pct: fiatPct },
      realEstate: { usd: realEstateShown.toFixed(), pct: realEstatePct },
    },
    trading: {
      open, closed, wins, losses,
      winRatePct: closed > 0 ? Math.round((wins / closed) * 100) : 0,
      progressPct: profile?.tradingProgress ?? 0,
      pnlUsd: (pnl._sum.pnl ?? ZERO).toFixed(),
    },
    signalStrength: signal ? { pct: signal.pct, planName: signal.planName } : null,
    activity: toActivityRows(entries, ACTIVITY_ROWS),
  };
}
