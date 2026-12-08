import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { loadAnalytics } from "@/lib/admin/analytics";
import { formatDateTime } from "@/lib/admin/format";
import { EARN_KIND_INFO } from "@/lib/earn/labels";
import { formatMoney } from "@/lib/money";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Analytics" };

function Tile({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4" data-testid={testId}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

const usd = (value: string) => formatMoney(Number(value));

export default async function AnalyticsPage() {
  const admin = await requireAdmin();
  const a = await loadAnalytics(prisma, admin.id);
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Analytics</h1>
        <p className="mt-1 text-sm text-muted-foreground">Live figures from the database, as of {formatDateTime(a.generatedAt)}. Money figures count REAL accounts only unless stated.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile testId="stat-users" label="Users" value={String(a.users.total)} hint={`${a.users.newLast7Days} new in the last 7 days, ${a.users.suspended} suspended`} />
        <Tile testId="stat-verified" label="Verified users" value={String(a.users.verified)} hint={`${a.users.pendingKyc} verification${a.users.pendingKyc === 1 ? "" : "s"} pending`} />
        <Tile testId="stat-deposits" label="Deposits (completed)" value={usd(a.transfers.deposits.usd)} hint={`${a.transfers.deposits.count} deposits, ${a.transfers.pendingDeposits} pending`} />
        <Tile testId="stat-withdrawals" label="Withdrawals (completed)" value={usd(a.transfers.withdrawals.usd)} hint={`${a.transfers.withdrawals.count} withdrawals, ${a.transfers.pendingWithdrawals} pending`} />
        <Tile testId="stat-trades" label="Open trades" value={String(a.trades.open)} hint={`${a.trades.openReal} on real accounts, ${a.trades.closed} closed in total`} />
        <Tile testId="stat-prime" label="Prime subscribers" value={String(a.prime)} />
        <Tile testId="stat-cards" label="Active cards" value={String(a.cards.active)} hint={`${a.cards.frozen} frozen, ${a.cards.requested} requested`} />
        <Tile testId="stat-signals" label="Signal purchases" value={String(a.signalPurchases.count)} hint={`${usd(a.signalPurchases.realUsd)} paid on real accounts`} />
        <Tile testId="stat-cold" label="Cold storage" value={usd(a.coldStorageUsd)} hint="Held in vaults on real accounts" />
      </div>
      <div className="space-y-3">
        <h2 className="font-semibold">Active earn positions</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {a.earn.map((row) => (
            <Tile key={row.kind} testId={`stat-earn-${row.kind}`} label={EARN_KIND_INFO[row.kind].label} value={usd(row.realUsd)} hint={`${row.active} active across all accounts, principal shown for real accounts`} />
          ))}
        </div>
      </div>
    </section>
  );
}
