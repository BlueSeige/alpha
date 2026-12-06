import { ACCOUNT_MODES, type AccountMode } from "@/lib/mode";
import { NotFoundError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

/** Makes sure the user has a DEMO and a REAL account. Safe to call repeatedly and concurrently. */
export async function ensureTradingAccounts(db: Db, userId: string): Promise<Record<AccountMode, string>> {
  await db.tradingAccount.createMany({
    data: ACCOUNT_MODES.map((mode) => ({ userId, mode })),
    skipDuplicates: true,
  });
  const rows = await db.tradingAccount.findMany({ where: { userId } });
  const byMode = new Map(rows.map((row) => [row.mode, row.id]));
  return { DEMO: byMode.get("DEMO") as string, REAL: byMode.get("REAL") as string };
}

export async function getAccountId(db: Db, userId: string, mode: AccountMode): Promise<string> {
  const row = await db.tradingAccount.findUnique({ where: { userId_mode: { userId, mode } } });
  if (!row) throw new NotFoundError(`No ${mode} account for user ${userId}`);
  return row.id;
}

/** For auth hooks: a failure here must never break sign-up; the shell creates missing accounts lazily. */
export async function provisionAccountsSafely(db: Db, userId: string): Promise<void> {
  try {
    await ensureTradingAccounts(db, userId);
  } catch (error) {
    console.error("[accounts] could not create trading accounts", error);
  }
}
