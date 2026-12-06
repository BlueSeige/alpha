import { ensureTradingAccounts } from "@/lib/accounts";
import { prisma } from "@/lib/db";
import { getTotalValueUsd } from "@/lib/ledger/balances";
import type { AccountMode } from "@/lib/mode";

export type AccountBalances = Record<AccountMode, number>;

/** USD value of each account (available plus locked). Never throws: a failed lookup shows zero rather than breaking every page. */
export async function getAccountBalances(userId: string): Promise<AccountBalances> {
  try {
    const ids = await ensureTradingAccounts(prisma, userId);
    const [demo, real] = await Promise.all([getTotalValueUsd(prisma, ids.DEMO), getTotalValueUsd(prisma, ids.REAL)]);
    return { DEMO: demo.toNumber(), REAL: real.toNumber() };
  } catch (error) {
    console.error("[balances] could not load account balances", error);
    return { DEMO: 0, REAL: 0 };
  }
}
