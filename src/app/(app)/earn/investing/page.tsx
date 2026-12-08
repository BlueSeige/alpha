import { LineChart } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { Metadata } from "next";
import Link from "next/link";
import { sellStockAction } from "@/actions/investing";
import { TextField } from "@/components/auth/text-field";
import { BalanceVisibilityToggle, HideableAmount } from "@/components/dashboard/balance-visibility";
import { SelectStockSheet } from "@/components/earn/select-stock-sheet";
import { ActionDialog } from "@/components/manage/action-dialog";
import { RealEstateView } from "@/components/pages/real-estate-view";
import { ensureTradingAccounts } from "@/lib/accounts";
import { formatUsd } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { CAPTIONS } from "@/lib/earn/labels";
import { settleEarnLazily } from "@/lib/earn/settle";
import { listStocks } from "@/lib/investing/stocks";
import { availableOf } from "@/lib/ledger/balances";
import { dec, ZERO } from "@/lib/ledger/decimal";
import { getAccountMode } from "@/lib/mode-server";
import { isAdmin } from "@/lib/roles";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Investing" };

const TABS = [
  { id: "stocks", label: "Stocks" },
  { id: "real-estate", label: "Real Estate" },
] as const;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const raw = (await searchParams).tab;
  const tab = TABS.find((t) => t.id === (Array.isArray(raw) ? raw[0] : raw))?.id ?? "stocks";
  await settleEarnLazily(prisma, user.id);
  const mode = await getAccountMode();
  const accountId = (await ensureTradingAccounts(prisma, user.id))[mode];
  const [stocks, availableUsd] = await Promise.all([listStocks(prisma, user.id, mode), availableOf(prisma, accountId, "USD")]);
  const positions = stocks.filter((stock) => dec(stock.quantity).gt(0));
  const portfolio = positions.reduce((sum, stock) => sum.plus(stock.valueUsd), ZERO);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <nav aria-label="Investing sections" className="flex gap-6 border-b border-border">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.id === "stocks" ? "/earn/investing" : `/earn/investing?tab=${t.id}`}
            aria-current={t.id === tab ? "page" : undefined}
            className={cn("-mb-px border-b-2 pb-3 text-sm font-medium", t.id === tab ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "stocks" && (
        <>
          <section>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">Portfolio value <BalanceVisibilityToggle /></p>
            <p className="mt-1 text-3xl font-semibold" data-testid="portfolio-value"><HideableAmount>{formatUsd(portfolio.toFixed())}</HideableAmount></p>
            <p className="mt-1 text-xs text-muted-foreground">{CAPTIONS.stocks}</p>
          </section>

          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">Positions <span className="font-normal text-muted-foreground" data-testid="positions-count">{positions.length}</span></h2>
              <SelectStockSheet
                stocks={stocks.map((stock) => ({ symbol: stock.symbol, name: stock.name, priceUsd: stock.priceUsd, quantity: stock.quantity }))}
                availableUsd={availableUsd.toFixed()}
              />
            </div>

            <div className="overflow-x-auto rounded-2xl border border-border bg-card">
              <table className="w-full text-sm" data-testid="stock-table">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="p-4 font-medium">Stock</th>
                    <th className="p-4 font-medium">Current Price</th>
                    <th className="p-4 font-medium">24h change</th>
                    <th className="p-4 font-medium">In your portfolio</th>
                    <th className="p-4"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map((stock) => {
                    const change = stock.change24h === null ? null : Number(stock.change24h);
                    return (
                      <tr key={stock.symbol} data-testid={`stock-row-${stock.symbol}`} className="border-t border-border">
                        <td className="p-4 font-medium">{stock.name}</td>
                        <td className="p-4 tabular-nums">{formatUsd(stock.priceUsd)} / {stock.symbol}</td>
                        <td className="p-4 tabular-nums">
                          {change === null ? (
                            <span className="text-muted-foreground">-</span>
                          ) : (
                            <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", change >= 0 ? "bg-emerald-500/15 text-emerald-400" : "bg-destructive/15 text-destructive")}>
                              {change >= 0 ? "+" : ""}{stock.change24h}%
                            </span>
                          )}
                        </td>
                        <td className="p-4 tabular-nums"><HideableAmount>{stock.quantity} {stock.symbol} <span className="text-muted-foreground">{formatUsd(stock.valueUsd)}</span></HideableAmount></td>
                        <td className="w-32 p-4">
                          <ActionDialog
                            trigger="Sell"
                            title={`Sell ${stock.name}`}
                            description={`You receive USD at ${formatUsd(stock.priceUsd)} per ${stock.symbol}.`}
                            action={sellStockAction}
                            submitLabel="Sell"
                          >
                            <input type="hidden" name="symbol" value={stock.symbol} />
                            <TextField label="Quantity" name="quantity" inputMode="decimal" autoComplete="off" defaultValue={stock.quantity} endAdornment={<span className="text-sm font-semibold">{stock.symbol}</span>} className="pr-20" required />
                          </ActionDialog>
                        </td>
                      </tr>
                    );
                  })}
                  {positions.length === 0 && (
                    <tr><td colSpan={5} data-testid="stocks-empty"><EmptyState icon={LineChart} title="You do not hold any stocks yet" description="Choose Buy stocks to start." /></td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {tab === "real-estate" && <RealEstateView variant="embedded" userId={user.id} mode={mode} isAdmin={isAdmin(user.role)} />}
    </div>
  );
}
