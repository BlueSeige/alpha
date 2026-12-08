import { History } from "lucide-react";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import type { ActivityRow } from "@/lib/assets/view";
import { cn } from "@/lib/utils";

/** Real ledger entries only. Trades, profit and loss and mining appear here when those features post to the ledger. */
export function ActivityPanel({ rows }: { rows: ActivityRow[] }) {
  return (
    <div className="flex h-full flex-col">
      <h2 className="text-sm font-semibold">Recent activity</h2>
      <ul className="mt-3 flex-1 space-y-2 overflow-y-auto" data-testid="activity-list">
        {rows.map((row) => (
          <li key={row.id} className="row-in flex items-center justify-between gap-3 rounded-xl bg-secondary/40 px-3 py-2.5 text-sm">
            <div className="min-w-0">
              <p className="font-medium">{row.label}</p>
              <p className="text-xs text-muted-foreground">{formatDateTime(row.createdAt)}</p>
            </div>
            <div className="text-right tabular-nums">
              <p className={cn("font-medium", row.amount.startsWith("-") ? "text-destructive" : "text-emerald-400")}>
                <HideableAmount>{row.amount.startsWith("-") ? "" : "+"}{row.amount} {row.symbol}</HideableAmount>
              </p>
              <p className="text-xs text-muted-foreground"><HideableAmount>{formatUsd(row.valueUsd)}</HideableAmount></p>
            </div>
          </li>
        ))}
        {rows.length === 0 && <li><EmptyState icon={History} title="No recent activity yet" description="Deposits, trades and swaps show up here." /></li>}
      </ul>
    </div>
  );
}
