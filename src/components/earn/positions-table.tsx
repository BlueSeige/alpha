import { ProjectCover } from "@/components/earn/art";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { formatDateTime } from "@/lib/admin/format";
import { POSITION_STATUS_LABEL } from "@/lib/earn/labels";
import type { PositionRow } from "@/lib/earn/queries";
import { cn } from "@/lib/utils";

/** A user's history of one kind. Active rows show the return earned so far (pro rata, display only); closed rows show what was paid. */
export function PositionsTable({ positions, empty, noun }: { positions: PositionRow[]; empty: string; noun: string }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-card">
      <table className="w-full text-sm" data-testid="positions-table">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="p-4 font-medium">Reference</th>
            <th className="p-4 font-medium">{noun}</th>
            <th className="p-4 font-medium">Amount</th>
            <th className="p-4 font-medium">Return</th>
            <th className="p-4 font-medium">Started</th>
            <th className="p-4 font-medium">Ends</th>
            <th className="p-4 font-medium">Earned / paid</th>
            <th className="p-4 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => (
            <tr key={p.id} data-testid={`position-${p.reference}`} className="border-t border-border">
              <td className="p-4 font-mono text-xs">{p.reference}</td>
              <td className="p-4 font-medium">
                {p.kind === "REAL_ESTATE" ? (
                  <span className="flex items-center gap-3">
                    <ProjectCover id={p.productId} name={p.productName} artKey={p.productArt} className="h-9 w-14 shrink-0 rounded-md" />
                    {p.productName}
                  </span>
                ) : p.productName}
              </td>
              <td className="p-4 tabular-nums"><HideableAmount>{p.principal} {p.assetSymbol}{p.units ? <span className="text-muted-foreground"> ({p.units} {p.units === 1 ? "share" : "shares"})</span> : null}</HideableAmount></td>
              <td className="p-4 tabular-nums">{p.roiPct}%{p.termDays ? ` / ${p.termDays}d` : ""}</td>
              <td className="p-4 whitespace-nowrap text-muted-foreground">{formatDateTime(p.startedAt)}</td>
              <td className="p-4 whitespace-nowrap text-muted-foreground">{p.maturesAt ? formatDateTime(p.maturesAt) : "-"}</td>
              <td className="p-4 tabular-nums">
                {p.status === "ACTIVE" ? (
                  <HideableAmount>{p.accrued} {p.assetSymbol} <span className="text-muted-foreground">so far</span></HideableAmount>
                ) : (
                  <HideableAmount>{p.payout} {p.assetSymbol}{p.closedByAdmin && <span className="text-muted-foreground"> (closed by admin)</span>}</HideableAmount>
                )}
              </td>
              <td className="p-4">
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", p.status === "ACTIVE" ? "bg-primary/15 text-primary" : "bg-secondary text-muted-foreground")}>
                  {POSITION_STATUS_LABEL[p.status]}
                </span>
              </td>
            </tr>
          ))}
          {positions.length === 0 && <tr><td colSpan={8} className="p-6 text-muted-foreground" data-testid="positions-empty">{empty}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
