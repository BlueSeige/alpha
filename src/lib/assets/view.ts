import type { Prisma } from "@/generated/prisma/client";
import type { Bucket, LedgerEntryType } from "@/generated/prisma/enums";
import { ensureTradingAccounts } from "@/lib/accounts";
import { getBalances } from "@/lib/ledger/balances";
import { ZERO, dec } from "@/lib/ledger/decimal";
import { listEntries, type EntryWithAsset } from "@/lib/ledger/history";
import type { Db } from "@/lib/ledger/types";
import type { AccountMode } from "@/lib/mode";

/** Whole percentages that always sum to 100 (or 0 and 0 for an empty portfolio). */
export function splitPercentages(cryptoUsd: Prisma.Decimal, fiatUsd: Prisma.Decimal): { crypto: number; fiat: number } {
  const total = dec(cryptoUsd).plus(fiatUsd);
  if (total.lte(0)) return { crypto: 0, fiat: 0 };
  const crypto = dec(cryptoUsd).div(total).times(100).toDecimalPlaces(0).toNumber();
  return { crypto, fiat: 100 - crypto };
}

/**
 * What the user sees for a ledger entry. Holds, releases and the stake moving into a trade are internal moves, so they are not
 * shown. A closed trade shows its payout (the AVAILABLE leg) as "Trade closed"; a total loss has no payout leg and shows nothing
 * here (My trades shows it). Each side of a conversion shows as "Swap".
 */
export function activityLabel(type: LedgerEntryType, amount: Prisma.Decimal, bucket: Bucket): string | null {
  switch (type) {
    case "DEPOSIT": return "Deposit";
    case "WITHDRAWAL": return "Withdrawal";
    case "ADMIN_ADJUSTMENT": return amount.gt(0) ? "Balance credit" : "Balance debit";
    case "DEMO_RESET": return "Demo reset";
    case "TRADE_CLOSE": return bucket === "AVAILABLE" ? "Trade closed" : null;
    case "SWAP": return "Swap";
    // Each of these shows on its AVAILABLE leg; the LOCKED leg of a lock or unlock is hidden.
    case "SUBSCRIPTION": return bucket === "AVAILABLE" ? "Subscription" : null;
    case "REFERRAL_COMMISSION": return bucket === "AVAILABLE" ? "Referral reward" : null;
    case "SIGNAL_PURCHASE": return bucket === "AVAILABLE" ? "Signal purchase" : null;
    case "VAULT_LOCK": return bucket === "AVAILABLE" ? "Moved to cold storage" : null;
    case "VAULT_UNLOCK": return bucket === "AVAILABLE" ? "Moved from cold storage" : null;
    case "EARN_OPEN": return bucket === "AVAILABLE" ? "Earn subscription" : null;
    case "EARN_CLOSE": return bucket === "AVAILABLE" ? "Earn payout" : null;
    default: return null;
  }
}

export const VISIBLE: LedgerEntryType[] = [
  "DEPOSIT", "WITHDRAWAL", "ADMIN_ADJUSTMENT", "DEMO_RESET", "TRADE_CLOSE", "SWAP",
  "SUBSCRIPTION", "REFERRAL_COMMISSION", "SIGNAL_PURCHASE", "VAULT_LOCK", "VAULT_UNLOCK", "EARN_OPEN", "EARN_CLOSE",
];
const ACTIVITY_ROWS = 10;

export type AssetRow = {
  symbol: string; name: string; kind: "FIAT" | "CRYPTO"; priceUsd: string;
  available: string; locked: string; total: string; valueUsd: string;
};
export type ActivityRow = { id: string; createdAt: Date; label: string; symbol: string; amount: string; valueUsd: string };
export type AssetsData = { totalUsd: string; cryptoPct: number; fiatPct: number; rows: AssetRow[]; activity: ActivityRow[] };

/** The visible ledger entries as activity rows, newest first. Entries with no label (internal moves) are skipped. */
export function toActivityRows(entries: EntryWithAsset[], limit: number): ActivityRow[] {
  return entries
    .flatMap((entry) => {
      const label = activityLabel(entry.type, entry.amount, entry.bucket);
      return label
        ? [{ id: entry.id, createdAt: entry.createdAt, label, symbol: entry.asset.symbol, amount: entry.amount.toFixed(), valueUsd: dec(entry.amount).abs().times(dec(entry.usdPrice)).toFixed() }]
        : [];
    })
    .slice(0, limit);
}

export async function loadAssetsView(db: Db, userId: string, mode: AccountMode): Promise<AssetsData> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const [assets, holdings, { entries }] = await Promise.all([
    db.asset.findMany({ where: { enabled: true, kind: { in: ["FIAT", "CRYPTO"] } }, orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }] }),
    getBalances(db, accountId),
    listEntries(db, accountId, { limit: ACTIVITY_ROWS * 2, types: VISIBLE }),
  ]);
  const held = new Map(holdings.map((h) => [h.symbol, h]));
  const rows = assets
    .map((asset) => {
      const h = held.get(asset.symbol);
      const valueUsd = h?.valueUsd ?? ZERO;
      return {
        valueUsd,
        row: {
          symbol: asset.symbol, name: asset.name, kind: asset.kind === "FIAT" ? ("FIAT" as const) : ("CRYPTO" as const),
          priceUsd: asset.priceUsd.toFixed(),
          available: (h?.available ?? ZERO).toFixed(), locked: (h?.locked ?? ZERO).toFixed(),
          total: (h?.total ?? ZERO).toFixed(), valueUsd: valueUsd.toFixed(),
        } satisfies AssetRow,
      };
    })
    .sort((a, b) => b.valueUsd.comparedTo(a.valueUsd)) // stable: unheld assets keep the catalog order
    .map((entry) => entry.row);

  const sum = (kind: "CRYPTO" | "FIAT") => holdings.filter((h) => h.kind === kind).reduce((acc, h) => acc.plus(h.valueUsd), ZERO);
  const { crypto, fiat } = splitPercentages(sum("CRYPTO"), sum("FIAT"));
  const activity = toActivityRows(entries, ACTIVITY_ROWS);
  return {
    totalUsd: holdings.reduce((acc, h) => acc.plus(h.valueUsd), ZERO).toFixed(),
    cryptoPct: crypto,
    fiatPct: fiat,
    rows,
    activity,
  };
}
