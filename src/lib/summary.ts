import { ensureTradingAccounts } from "@/lib/accounts";
import { prisma } from "@/lib/db";
import type { Db } from "@/lib/ledger/types";

export type AccountSummary = {
  totalDeposits: number;
  totalWithdrawals: number;
  totalProfits: number;
  totalTrades: number;
};

const EMPTY: AccountSummary = { totalDeposits: 0, totalWithdrawals: 0, totalProfits: 0, totalTrades: 0 };

/**
 * REAL account only. Deposits and withdrawals in USD at the price captured when each entry was posted; admin adjustments are not
 * deposits. Trades count every REAL trade; profits sum the P&L of the closed ones (a loss is negative) plus the returns of closed earn positions.
 */
export async function loadAccountSummary(db: Db, userId: string): Promise<AccountSummary> {
  const ids = await ensureTradingAccounts(db, userId);
  const [rows, tradeCount, tradePnl, earnPnl] = await Promise.all([db.$queryRaw<{ type: string; total: string }[]>`
    SELECT "type"::text AS type, COALESCE(SUM(ABS("amount") * "usdPrice"), 0)::text AS total
    FROM "LedgerEntry"
    WHERE "accountId" = ${ids.REAL} AND "type" IN ('DEPOSIT', 'WITHDRAWAL')
    GROUP BY "type"`,
    db.trade.count({ where: { accountId: ids.REAL } }),
    db.trade.aggregate({ where: { accountId: ids.REAL, status: "CLOSED" }, _sum: { pnl: true } }),
    // Earn returns paid so far, valued in USD at each asset's current indicative price.
    db.$queryRaw<{ total: string }[]>`
    SELECT COALESCE(SUM(p."pnl" * a."priceUsd"), 0)::text AS total
    FROM "EarnPosition" p JOIN "Asset" a ON a."id" = p."assetId"
    WHERE p."accountId" = ${ids.REAL} AND p."status" = 'CLOSED'`,
  ]);
  const total = (type: string) => Number(rows.find((row) => row.type === type)?.total ?? 0);
  return { ...EMPTY, totalDeposits: total("DEPOSIT"), totalWithdrawals: total("WITHDRAWAL"), totalTrades: tradeCount, totalProfits: Number(tradePnl._sum.pnl?.toFixed() ?? 0) + Number(earnPnl[0]?.total ?? 0) };
}

/** Never throws: a failed lookup shows zeros rather than breaking every page. */
export async function getAccountSummary(userId: string): Promise<AccountSummary> {
  try {
    return await loadAccountSummary(prisma, userId);
  } catch (error) {
    console.error("[summary] could not load account summary", error);
    return { ...EMPTY };
  }
}
