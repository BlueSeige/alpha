import { ensureTradingAccounts } from "@/lib/accounts";
import { prisma } from "@/lib/db";

export type AccountSummary = {
  totalDeposits: number;
  totalWithdrawals: number;
  totalProfits: number;
  totalTrades: number;
};

const EMPTY: AccountSummary = { totalDeposits: 0, totalWithdrawals: 0, totalProfits: 0, totalTrades: 0 };

/**
 * REAL account only. Deposits and withdrawals are summed in USD at the price captured when each entry was posted;
 * admin adjustments are not deposits. Profits and trades arrive with sub-project 4.
 */
export async function getAccountSummary(userId: string): Promise<AccountSummary> {
  try {
    const ids = await ensureTradingAccounts(prisma, userId);
    const rows = await prisma.$queryRaw<{ type: string; total: string }[]>`
      SELECT "type"::text AS type, COALESCE(SUM(ABS("amount") * "usdPrice"), 0)::text AS total
      FROM "LedgerEntry"
      WHERE "accountId" = ${ids.REAL} AND "type" IN ('DEPOSIT', 'WITHDRAWAL')
      GROUP BY "type"`;
    const total = (type: string) => Number(rows.find((row) => row.type === type)?.total ?? 0);
    return { ...EMPTY, totalDeposits: total("DEPOSIT"), totalWithdrawals: total("WITHDRAWAL") };
  } catch (error) {
    console.error("[summary] could not load account summary", error);
    return { ...EMPTY };
  }
}
