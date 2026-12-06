import { describe, expect, it } from "vitest";
import { getAccountBalances } from "@/lib/balances";
import { getAccountSummary } from "@/lib/summary";

// These pin the contract the shell relies on. Sub-project 1 replaces the bodies, not the shapes.
describe("data seams", () => {
  it("balances are zero for both modes until the ledger exists", async () => {
    expect(await getAccountBalances("any-user")).toEqual({ DEMO: 0, REAL: 0 });
  });

  it("the account summary is all zeros until the ledger exists", async () => {
    expect(await getAccountSummary("any-user")).toEqual({
      totalDeposits: 0,
      totalWithdrawals: 0,
      totalProfits: 0,
      totalTrades: 0,
    });
  });
});
