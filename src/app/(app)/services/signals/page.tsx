import { History, Radio } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BalanceVisibilityToggle, HideableAmount } from "@/components/dashboard/balance-visibility";
import { SignalPlanCard } from "@/components/services/signal-plan-card";
import { TradeIdeaCard } from "@/components/services/trade-idea-card";
import { ensureTradingAccounts } from "@/lib/accounts";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { CAPTIONS, PLATFORM_PRODUCT_DEMO_ONLY } from "@/lib/earn/labels";
import { platformProductAllowed } from "@/lib/earn/rules";
import { availableOf } from "@/lib/ledger/balances";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";
import { activeSignal, listIdeasForBuyer, listMyPurchases, listSignalPlans } from "@/lib/signals/queries";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Signals" };

const SEGMENTS = 15;
const TABS = [
  { id: "signals", label: "Signals" },
  { id: "history", label: "Your history" },
  { id: "how", label: "How it works" },
] as const;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const raw = (await searchParams).tab;
  const tab = TABS.find((t) => t.id === (Array.isArray(raw) ? raw[0] : raw))?.id ?? "signals";
  const mode = await getAccountMode();
  const now = new Date();
  const accountId = (await ensureTradingAccounts(prisma, user.id))[mode];
  const [balance, active, plans, ideas, purchases] = await Promise.all([
    availableOf(prisma, accountId, "USD"),
    activeSignal(prisma, accountId, now),
    listSignalPlans(prisma),
    listIdeasForBuyer(prisma, accountId, now),
    tab === "history" ? listMyPurchases(prisma, user.id, mode) : Promise.resolve([]),
  ]);
  const blockedReason = platformProductAllowed(mode) ? null : PLATFORM_PRODUCT_DEMO_ONLY;
  const pct = active?.pct ?? 0;
  const lit = Math.round((pct / 100) * SEGMENTS);
  const isAdmin = user.role === "ADMIN";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <section className="flex items-start justify-between gap-3 rounded-2xl border border-border bg-card p-5">
          <div>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">Signal Balance <BalanceVisibilityToggle /></p>
            <p className="mt-1 text-3xl font-semibold" data-testid="signal-balance"><HideableAmount>{formatUsd(balance.toFixed())}</HideableAmount></p>
            <p className="mt-1 text-xs text-muted-foreground">Your available USD on the active account.</p>
          </div>
          <Link href="/deposit" className="rounded-full bg-secondary px-4 py-2 text-sm font-medium hover:bg-secondary/70">Deposit</Link>
        </section>
        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-muted-foreground">Signal strength</h2>
            <span className={cn("text-sm font-semibold", active ? "text-emerald-400" : "text-destructive")} data-testid="signal-strength">{pct}%</span>
          </div>
          <div className="mt-3 grid grid-cols-[repeat(15,minmax(0,1fr))] gap-1" role="img" aria-label={`Signal strength ${pct}%`}>
            {Array.from({ length: SEGMENTS }, (_, i) => (
              <span key={i} className={cn("h-2 rounded-full", i < lit ? "bg-emerald-400" : "bg-destructive/60")} />
            ))}
          </div>
          <p className="mt-4 text-sm text-muted-foreground">Your active signal is: <span className="font-medium text-foreground" data-testid="active-signal">{active?.planName ?? "-"}</span></p>
          <p className="mt-1 text-xs text-muted-foreground">{CAPTIONS.statistics}</p>
        </section>
      </div>

      <nav aria-label="Signals sections" className="flex gap-6 border-b border-border">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.id === "signals" ? "/services/signals" : `/services/signals?tab=${t.id}`}
            aria-current={t.id === tab ? "page" : undefined}
            className={cn("-mb-px border-b-2 pb-3 text-sm font-medium", t.id === tab ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "signals" && (
        <div className="space-y-6">
          {blockedReason && <p role="status" className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">{blockedReason}. Switch to your demo account to buy a signal.</p>}
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Signals</h2>
            {isAdmin && (
              <Link href="/manage/services/signals" className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">
                <Plus className="size-4" aria-hidden /> Add signal
              </Link>
            )}
          </div>
          {plans.length === 0 ? (
            <EmptyState icon={Radio} title="No signals are available yet" description="New signal plans appear here when they are published." data-testid="signals-empty" />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {plans.map((plan) => (
                <SignalPlanCard key={plan.id} plan={plan} balanceUsd={balance.toFixed()} blockedReason={blockedReason} isAdmin={isAdmin} />
              ))}
            </div>
          )}
          {ideas.length > 0 && (
            <div className="space-y-4">
              <h2 className="font-semibold">Trade ideas for you</h2>
              <div className="grid gap-4 md:grid-cols-2" data-testid="ideas">
                {ideas.map((idea) => <TradeIdeaCard key={idea.id} idea={idea} />)}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "history" && (
        purchases.length === 0 ? (
          <EmptyState icon={History} title="No signal purchases on this account yet" data-testid="history-empty" />
        ) : (
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card px-5 text-sm" data-testid="history-list">
            {purchases.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span className="font-medium">{p.planName} <span className="font-mono text-xs text-muted-foreground">{p.reference}</span></span>
                <span className="text-muted-foreground">{formatUsd(p.priceUsd)} · {p.strength}% · {formatDateTime(p.startsAt)} to {formatDateTime(p.endsAt)}</span>
              </li>
            ))}
          </ul>
        )
      )}

      {tab === "how" && (
        <div className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
          <p>A signal is a plan you buy with the available USD on your active account. While it is running, you can see the trade ideas our analysts publish for it.</p>
          <p>Each idea lists the instrument, direction, leverage, duration and optional take-profit and stop-loss levels. Enter a stake and trade it in one click; it opens as an ordinary trade at the current price, with all the usual checks.</p>
          <p>Signal strength is a number entered by the platform for demonstration. It does not change your fills, your results or what you are allowed to do. A signal is not a promise of profit.</p>
          <p>{CAPTIONS.statistics}</p>
        </div>
      )}
    </div>
  );
}
