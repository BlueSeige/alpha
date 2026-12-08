import { Vault } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { Metadata } from "next";
import Link from "next/link";
import { addToVaultAction, removeFromVaultAction } from "@/actions/vaults";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { BalanceVisibilityToggle, HideableAmount } from "@/components/dashboard/balance-visibility";
import { ActionDialog } from "@/components/manage/action-dialog";
import { ensureTradingAccounts } from "@/lib/accounts";
import { formatUsd } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { ZERO } from "@/lib/ledger/decimal";
import { getBalances } from "@/lib/ledger/balances";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { vaultHoldings } from "@/lib/vaults";

export const metadata: Metadata = { title: "Cold Storage" };

const TABS = [
  { id: "assets", label: "Assets" },
  { id: "how", label: "How it works" },
] as const;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const raw = (await searchParams).tab;
  const tab = TABS.find((t) => t.id === (Array.isArray(raw) ? raw[0] : raw))?.id ?? "assets";
  const mode = await getAccountMode();
  const accountId = (await ensureTradingAccounts(prisma, user.id))[mode];
  const [vault, balances] = await Promise.all([vaultHoldings(prisma, accountId), getBalances(prisma, accountId)]);
  const total = vault.reduce((sum, row) => sum.plus(row.valueUsd), ZERO);
  const candidates = balances.filter((holding) => holding.available.gt(0));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <nav aria-label="Cold storage sections" className="flex gap-6 border-b border-border">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.id === "assets" ? "/services/cold-storage" : `/services/cold-storage?tab=${t.id}`}
            aria-current={t.id === tab ? "page" : undefined}
            className={cn("-mb-px border-b-2 pb-3 text-sm font-medium", t.id === tab ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "assets" && (
        <>
          <section>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">Cold Storage Value <BalanceVisibilityToggle /></p>
            <p className="mt-1 text-3xl font-semibold" data-testid="vault-total"><HideableAmount>{formatUsd(total.toFixed())}</HideableAmount></p>
            <p className="mt-1 text-xs text-muted-foreground">Funds in cold storage cannot be withdrawn, traded or converted until you move them back.</p>
          </section>

          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">Your assets</h2>
              <div className="w-40">
                <ActionDialog
                  trigger="Add asset"
                  title="Add an asset to cold storage"
                  description="The amount leaves your available balance and stays locked until you move it back."
                  action={addToVaultAction}
                  submitLabel="Move to cold storage"
                  disabled={candidates.length === 0}
                  toast={{ title: "Moved to cold storage" }}
                  celebrate={{ title: "Locked in cold storage", description: (_data, message) => message }}
                >
                  <SelectField label="Asset" name="symbol" required defaultValue="">
                    <option value="" disabled>Choose an asset</option>
                    {candidates.map((holding) => (
                      <option key={holding.symbol} value={holding.symbol}>{holding.symbol} ({holding.name}) - available {holding.available.toFixed()}</option>
                    ))}
                  </SelectField>
                  <TextField label="Amount" name="amount" inputMode="decimal" autoComplete="off" required />
                </ActionDialog>
              </div>
            </div>
            {candidates.length === 0 && <p className="text-xs text-muted-foreground">You have no available funds to move. <Link href="/deposit" className="text-primary hover:underline">Deposit</Link></p>}

            <div className="overflow-x-auto rounded-2xl border border-border bg-card">
              <table className="w-full text-sm" data-testid="vault-table">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="p-4 font-medium">Asset</th>
                    <th className="p-4 font-medium">Current Price</th>
                    <th className="p-4 font-medium">In Wallet</th>
                    <th className="p-4 font-medium">Current Value</th>
                    <th className="p-4"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {vault.map((row) => (
                    <tr key={row.symbol} data-testid={`vault-row-${row.symbol}`} className="border-t border-border">
                      <td className="p-4 font-medium">{row.name} <span className="text-muted-foreground">{row.symbol}</span></td>
                      <td className="p-4 tabular-nums">{formatUsd(row.priceUsd.toFixed())}</td>
                      <td className="p-4 tabular-nums"><HideableAmount>{row.amount.toFixed()} {row.symbol}</HideableAmount></td>
                      <td className="p-4 tabular-nums"><HideableAmount>{formatUsd(row.valueUsd.toFixed())}</HideableAmount></td>
                      <td className="w-44 p-4">
                        <ActionDialog
                          trigger="Move to wallet"
                          title={`Move ${row.symbol} to your wallet`}
                          description="The amount becomes available again straight away."
                          action={removeFromVaultAction}
                          submitLabel="Move to wallet"
                          toast={{ title: "Moved to your wallet" }}
                        >
                          <input type="hidden" name="symbol" value={row.symbol} />
                          <TextField label="Amount" name="amount" inputMode="decimal" autoComplete="off" defaultValue={row.amount.toFixed()} endAdornment={<span className="text-sm font-semibold">{row.symbol}</span>} className="pr-20" required />
                        </ActionDialog>
                      </td>
                    </tr>
                  ))}
                  {vault.length === 0 && (
                    <tr><td colSpan={5} data-testid="vault-empty"><EmptyState icon={Vault} title="No cold storage assets found" description="Add an asset to lock it away from trading." /></td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {tab === "how" && (
        <div className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
          <p>Cold storage is a locked vault inside your account. Choose an asset and an amount, and it moves out of your available balance into the vault.</p>
          <p>While it is there, the amount cannot be withdrawn, traded or converted. There is no waiting period: move it back to your wallet whenever you like and it is available again straight away.</p>
          <p>It works the same on your demo and your real account. Your cold storage value counts towards your total balance.</p>
        </div>
      )}
    </div>
  );
}
