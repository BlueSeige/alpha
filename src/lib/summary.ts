export type AccountSummary = {
  totalDeposits: number;
  totalWithdrawals: number;
  totalProfits: number;
  totalTrades: number;
};

/** Stub until the ledger and trading exist (sub-projects 1 and 4). Replace the body, keep the signature. */
export async function getAccountSummary(userId: string): Promise<AccountSummary> {
  void userId;
  return { totalDeposits: 0, totalWithdrawals: 0, totalProfits: 0, totalTrades: 0 };
}
