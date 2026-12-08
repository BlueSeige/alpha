"use client";

import { SearchX } from "lucide-react";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { EmptyState } from "@/components/ui/empty-state";
import { Search } from "lucide-react";
import { useState } from "react";
import { DepositDialog, type DepositStart } from "@/components/transfers/deposit-dialog";
import { WithdrawDialog, type WithdrawStart } from "@/components/transfers/withdraw-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AssetRow } from "@/lib/assets/view";
import { formatMoney } from "@/lib/money";
import type { DepositChoices, WithdrawAsset } from "@/lib/transfers/queries";

type Props = {
  rows: AssetRow[];
  /** Null in a read-only view: no buttons and no dialogs. */
  depositChoices: DepositChoices | null;
  withdrawAssets: WithdrawAsset[] | null;
  disabledReason?: string;
  /** Simulation mode: the deposit and withdrawal dialogs show the example-details notice. */
  simulation: boolean;
};

export function AssetsTable({ rows, depositChoices, withdrawAssets, disabledReason, simulation }: Props) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [deposit, setDeposit] = useState<DepositStart | null>(null);
  const [withdraw, setWithdraw] = useState<WithdrawStart | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);

  const needle = q.trim().toLowerCase();
  const shown = rows.filter(
    (r) => (!kind || r.kind === kind) && (!needle || r.symbol.toLowerCase().includes(needle) || r.name.toLowerCase().includes(needle)),
  );
  const actions = depositChoices !== null && withdrawAssets !== null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">All your assets</h2>
        <div className="flex w-full gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search for assets" aria-label="Search for assets" className="h-11 w-full bg-background pl-9 sm:w-56" />
          </div>
          <select value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Asset type" className="h-11 shrink-0 rounded-lg border border-input bg-background px-3 text-sm outline-none">
            <option value="">All assets</option>
            <option value="CRYPTO">Crypto</option>
            <option value="FIAT">Fiat</option>
          </select>
        </div>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="stack-table w-full text-left text-sm" data-testid="assets-table">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Asset</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Current price (USD)</th>
              <th className="px-4 py-3 font-medium">In your wallet</th>
              {actions && <th className="px-4 py-3 font-medium">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.symbol} className="border-t border-border" data-testid={`asset-${row.symbol}`}>
                <td data-label="Asset" className="px-4 py-3 font-medium">{row.name} <span className="text-muted-foreground">{row.symbol}</span></td>
                <td data-label="Type" className="px-4 py-3">{row.kind === "FIAT" ? "Fiat" : "Crypto"}</td>
                <td data-label="Price (USD)" className="px-4 py-3 tabular-nums">{formatMoney(Number(row.priceUsd))}/{row.symbol}</td>
                <td data-label="In your wallet" className="px-4 py-3 tabular-nums">
                  <HideableAmount><span data-testid={`holding-${row.symbol}`}>{row.total} {row.symbol}</span>{" "}
                  <span className="text-muted-foreground">{formatMoney(Number(row.valueUsd))}</span></HideableAmount>
                  {row.locked !== "0" && <span className="ml-2 text-xs text-amber-400">({row.locked} locked)</span>}
                </td>
                {actions && (
                  <td data-label="" className="px-4 py-3">
                    <div className="flex gap-2">
                      <Button variant="secondary" size="sm" disabled={Boolean(disabledReason)} title={disabledReason} onClick={() => { setDeposit({ symbol: row.symbol, kind: row.kind }); setDepositOpen(true); }}>Deposit</Button>
                      <Button variant="secondary" size="sm" disabled={Boolean(disabledReason)} title={disabledReason} onClick={() => { setWithdraw({ symbol: row.symbol, kind: row.kind }); setWithdrawOpen(true); }}>Withdraw</Button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <EmptyState icon={SearchX} title="No assets match your search" description="Try a different name or symbol." />}
      </div>
      {depositChoices && <DepositDialog open={depositOpen} onOpenChange={setDepositOpen} choices={depositChoices} start={deposit} simulation={simulation} />}
      {withdrawAssets && <WithdrawDialog open={withdrawOpen} onOpenChange={setWithdrawOpen} assets={withdrawAssets} start={withdraw} simulation={simulation} />}
    </div>
  );
}
