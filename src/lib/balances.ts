import type { AccountMode } from "@/lib/mode";

export type AccountBalances = Record<AccountMode, number>;

/** Stub until sub-project 1 (ledger). Replace the body, keep the signature. */
export async function getAccountBalances(userId: string): Promise<AccountBalances> {
  void userId;
  return { DEMO: 0, REAL: 0 };
}
