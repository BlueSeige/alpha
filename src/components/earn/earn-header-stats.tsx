import { BalanceVisibilityToggle, HideableAmount } from "@/components/dashboard/balance-visibility";
import { RoiCalculator, type CalculatorPool } from "@/components/earn/roi-calculator";
import { formatUsd } from "@/lib/admin/format";
import { EARN_KIND_INFO } from "@/lib/earn/labels";
import type { EarnSummary } from "@/lib/earn/queries";

const plural = (count: number, kind: "STAKE" | "MINING") => `${count} ${count === 1 ? EARN_KIND_INFO[kind].noun : EARN_KIND_INFO[kind].plural}`;

function Stat({ value, title, sub, testId }: { value: string; title: string; sub: string; testId: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5" data-testid={testId}>
      <p className="text-2xl font-semibold"><HideableAmount>{value}</HideableAmount></p>
      <p className="mt-2 font-medium">{title}</p>
      <p className="text-sm text-muted-foreground">{sub}</p>
    </div>
  );
}

/** Stake: three cards. Mining: the total with Calculate ROI, and a panel with cycle, hashrate, active and closed counts. */
export function EarnHeaderStats({ kind, summary, cycle, pools }: { kind: "STAKE" | "MINING"; summary: EarnSummary; cycle: string; pools: CalculatorPool[] }) {
  if (kind === "STAKE") {
    return (
      <section className="grid gap-4 sm:grid-cols-3" aria-label="Staking totals">
        <Stat testId="stat-total" value={formatUsd(summary.totalUsd)} title="Total stakings" sub={plural(summary.totalCount, "STAKE")} />
        <Stat testId="stat-active" value={formatUsd(summary.activeUsd)} title="Active stakings" sub={plural(summary.activeCount, "STAKE")} />
        <Stat testId="stat-closed" value={formatUsd(summary.closedUsd)} title="Closed stakings" sub={plural(summary.closedCount, "STAKE")} />
      </section>
    );
  }
  const label = "text-xs font-medium uppercase tracking-wide text-muted-foreground";
  return (
    <section className="grid gap-4 lg:grid-cols-2" aria-label="Mining totals">
      <div className="rounded-2xl border border-border bg-card p-5" data-testid="stat-total">
        <p className={`flex items-center gap-2 ${label}`}>Your total minings <BalanceVisibilityToggle /></p>
        <p className="mt-2 text-3xl font-semibold"><HideableAmount>{formatUsd(summary.activeUsd)}</HideableAmount></p>
        <p className="mt-1 text-xs font-medium uppercase text-muted-foreground">{plural(summary.activeCount, "MINING")} active</p>
        <div className="mt-5"><RoiCalculator pools={pools} /></div>
      </div>
      <div className="grid grid-cols-2 gap-5 rounded-2xl border border-border bg-card p-5">
        <div><p className={label}>Cycle</p><p className="mt-1 text-lg font-semibold uppercase">{cycle}</p></div>
        <div data-testid="stat-hashrate"><p className={label}>Total hashrate</p><p className="mt-1 text-lg font-semibold">{Number(summary.totalHashrateGhs).toLocaleString("en-US")} GH/s</p></div>
        <div data-testid="stat-active"><p className={label}>Active minings</p><p className="mt-1 text-lg font-semibold">{summary.activeCount}</p></div>
        <div data-testid="stat-closed"><p className={label}>Closed minings</p><p className="mt-1 text-lg font-semibold">{summary.closedCount}</p></div>
      </div>
    </section>
  );
}
