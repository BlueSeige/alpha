import { EmptyState } from "@/components/ui/empty-state";
import { Receipt, Wallet } from "lucide-react";
import Link from "next/link";
import { ActivityPanel } from "@/components/assets/activity-panel";
import { BalanceVisibilityToggle, HideableAmount } from "@/components/dashboard/balance-visibility";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { DashboardTicket } from "@/components/dashboard/dashboard-ticket";
import { MoveMoneyMenu } from "@/components/pages/move-money-menu";
import type { Subject } from "@/components/pages/notifications-view";
import { RestrictionBanner } from "@/components/shell/restriction-banner";
import { Button } from "@/components/ui/button";
import { getActiveRestrictions } from "@/lib/admin/restrictions";
import { formatUsd } from "@/lib/admin/format";
import { loadDashboard } from "@/lib/dashboard/load";
import { prisma } from "@/lib/db";
import type { AccountMode } from "@/lib/mode";
import { getTicketData } from "@/lib/trades/queries";
import { cn } from "@/lib/utils";

type Props = { subject: Subject; mode: AccountMode; readOnly?: boolean };

const SIGNAL_SEGMENTS = 15;
const CATEGORY_STYLE = {
  crypto: { label: "Crypto", dot: "bg-primary" },
  stocks: { label: "Stocks", dot: "bg-sky-400" },
  fiat: { label: "Fiat", dot: "bg-indigo-500" },
  realEstate: { label: "Real Estate", dot: "bg-rose-500" },
} as const;

/** The dashboard of the subject's account in `mode`. Read-only (an admin viewing a user) hides the actions and the ticket. */
export async function DashboardView({ subject, mode, readOnly = false }: Props) {
  const [data, ticket, restrictions] = await Promise.all([
    loadDashboard(prisma, subject.userId, mode),
    readOnly ? Promise.resolve(null) : getTicketData(prisma, subject.userId, mode),
    readOnly ? Promise.resolve([]) : getActiveRestrictions(prisma, subject.userId),
  ]);
  const lock = restrictions.find((r) => r.kind === "TRADING_LOCKED");
  const { categories, trading, signalStrength } = data;
  const keys = ["crypto", "stocks", "fiat", "realEstate"] as const;
  const empty = keys.every((key) => categories[key].pct === 0);
  const litSegments = signalStrength ? Math.round((signalStrength.pct / 100) * SIGNAL_SEGMENTS) : 0;

  return (
    <section className="space-y-6" data-subject={subject.userId}>
      <h1 className="sr-only">Dashboard</h1>
      {!readOnly && <RestrictionBanner userId={subject.userId} kind="TRADING_LOCKED" />}
      <div className="grid overflow-hidden rounded-2xl bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)]">
        <div className="space-y-8 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <span className="text-sm font-medium">Total Balance</span>
                <BalanceVisibilityToggle />
              </div>
              <p className="mt-1 text-3xl font-semibold tabular-nums" data-testid="dashboard-total">
                <HideableAmount>{formatUsd(data.totalUsd)}</HideableAmount>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                <HideableAmount>{formatUsd(data.availableUsd)} available · {formatUsd(data.lockedUsd)} locked</HideableAmount>
              </p>
            </div>
            {!readOnly && (
              <div className="hidden items-center gap-2 sm:flex">
                <MoveMoneyMenu />
                <div className="flex overflow-hidden rounded-lg bg-secondary">
                  <Button asChild variant="ghost" size="icon" className="size-11 rounded-none" aria-label="Assets" title="Assets">
                    <Link href="/assets"><Wallet className="size-5" /></Link>
                  </Button>
                  <Button asChild variant="ghost" size="icon" className="size-11 rounded-none" aria-label="Trades" title="Trades">
                    <Link href="/trade"><Receipt className="size-5" /></Link>
                  </Button>
                </div>
              </div>
            )}
          </div>

          {!readOnly && <QuickActions />}

          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-muted-foreground">Top Assets</h2>
              {!readOnly && <Link href="/assets" className="text-sm font-medium text-primary hover:underline">View all assets &rsaquo;</Link>}
            </div>
            <ul className="mt-3 divide-y divide-border" data-testid="top-assets">
              {data.topAssets.map((asset) => (
                <li key={asset.symbol} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary" aria-hidden>{asset.symbol.slice(0, 1)}</span>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{asset.name}</p>
                      <p className="text-sm text-muted-foreground">{asset.symbol}</p>
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-medium"><HideableAmount>{formatUsd(asset.valueUsd)}</HideableAmount></p>
                    <p className="text-sm text-muted-foreground"><HideableAmount>{asset.amount} {asset.symbol}</HideableAmount></p>
                  </div>
                </li>
              ))}
              {data.topAssets.length === 0 && <li><EmptyState icon={Wallet} title="No assets yet" description="Make a deposit to get started." action={{ label: "Deposit", href: "/deposit" }} /></li>}
            </ul>
          </div>
        </div>

        <div className="space-y-8 border-t border-border bg-card/40 p-6 lg:border-l lg:border-t-0">
          <div>
            <h2 className="text-sm font-semibold text-muted-foreground">Categories</h2>
            <div className="mt-4 flex h-7 gap-0.5 overflow-hidden rounded-lg bg-secondary" role="img" aria-label="Portfolio split" data-testid="categories-bar">
              {!empty && keys.map((key) => categories[key].pct > 0 && <div key={key} className={CATEGORY_STYLE[key].dot} style={{ width: `${categories[key].pct}%` }} />)}
            </div>
            <div className="mt-4 grid grid-cols-3 gap-y-4 text-sm">
              {keys.map((key) => (
                <div key={key}>
                  <p className="flex items-center gap-2 text-muted-foreground"><span className={cn("size-2 rounded-full", CATEGORY_STYLE[key].dot)} />{CATEGORY_STYLE[key].label}</p>
                  <p className="mt-1 text-base font-semibold" data-testid={`category-${key}`}>{categories[key].pct}%</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-muted-foreground">Trading progress</h2>
              <span className="text-sm font-semibold" data-testid="trading-progress">{trading.progressPct}%</span>
            </div>
            <div className="mt-3 h-3 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={trading.progressPct} aria-label="Trading progress">
              <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${trading.progressPct}%` }} />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Win rate <span className="font-medium text-foreground" data-testid="win-rate">{trading.winRatePct}%</span> · {trading.closed} closed ({trading.wins} won, {trading.losses} lost) · {trading.open} open
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-muted-foreground">Signal strength</h2>
              <span className={cn("text-sm font-semibold", signalStrength ? "text-emerald-400" : "text-destructive")} data-testid="signal-strength">{signalStrength?.pct ?? 0}%</span>
            </div>
            <div className="mt-3 grid grid-cols-[repeat(15,minmax(0,1fr))] gap-1" role="img" aria-label={`Signal strength ${signalStrength?.pct ?? 0}%`}>
              {Array.from({ length: SIGNAL_SEGMENTS }, (_, index) => (
                <div key={index} className={cn("h-3 rounded-sm", index < litSegments ? "bg-emerald-500" : "bg-red-900/70")} />
              ))}
            </div>
            {signalStrength && <p className="mt-2 text-xs text-muted-foreground">{signalStrength.planName}</p>}
          </div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-h-64 rounded-2xl bg-background p-6"><ActivityPanel rows={data.activity} /></div>
        {ticket && (
          <div className="rounded-2xl bg-background p-5">
            <DashboardTicket ticket={ticket} lockedReason={lock ? `Trading is locked: ${lock.reason}` : null} />
          </div>
        )}
      </div>
    </section>
  );
}
