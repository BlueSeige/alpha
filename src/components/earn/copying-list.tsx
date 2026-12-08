import { Copy } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusPill } from "@/components/ui/status-pill";
import { stopCopyAction } from "@/actions/earn";
import { ExpertAvatar } from "@/components/earn/art";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { ActionDialog } from "@/components/manage/action-dialog";
import { formatDateTime } from "@/lib/admin/format";
import type { CopyingRow } from "@/lib/earn/copy";
import { CAPTIONS, POSITION_STATUS_LABEL } from "@/lib/earn/labels";
import { cn } from "@/lib/utils";

const signed = (value: string) => (Number(value) > 0 ? `+${value}` : value);

/** The user's copies: running ones show the result so far and a Cancel button; stopped ones show what was paid. */
export function CopyingList({ rows }: { rows: CopyingRow[] }) {
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm" data-testid="copying-table">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-4 font-medium">Reference</th>
              <th className="p-4 font-medium">Expert</th>
              <th className="p-4 font-medium">Amount</th>
              <th className="p-4 font-medium">Started</th>
              <th className="p-4 font-medium">Result</th>
              <th className="p-4 font-medium">Status</th>
              <th className="p-4"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} data-testid={`position-${row.reference}`} className="row-in border-t border-border">
                <td className="p-4 font-mono text-xs">{row.reference}</td>
                <td className="p-4">
                  <span className="flex items-center gap-3">
                    <ExpertAvatar id={row.productId} name={row.expertName} artKey={row.productArt} imageId={row.productImageId} className="size-9" />
                    <span><span className="font-medium">{row.expertName}</span> <span className="text-muted-foreground">{row.handle}</span></span>
                  </span>
                </td>
                <td className="p-4 tabular-nums"><HideableAmount>{row.principal} {row.assetSymbol}</HideableAmount></td>
                <td className="p-4 whitespace-nowrap text-muted-foreground">{formatDateTime(row.startedAt)}</td>
                <td className="p-4 tabular-nums">
                  {row.running ? (
                    <HideableAmount>
                      <span className={cn("font-medium", Number(row.running.result) < 0 ? "text-destructive" : "text-emerald-400")}>{signed(row.running.result)} {row.assetSymbol}</span>{" "}
                      <span className="text-muted-foreground">({signed(row.running.percentSum)}% so far)</span>
                    </HideableAmount>
                  ) : (
                    <HideableAmount>{row.payout} {row.assetSymbol} <span className="text-muted-foreground">paid</span></HideableAmount>
                  )}
                </td>
                <td className="p-4">
                  <StatusPill status={row.status} label={row.status === "ACTIVE" ? "Copying" : row.closedByAdmin ? "Closed by admin" : POSITION_STATUS_LABEL[row.status]} />
                </td>
                <td className="w-32 p-4">
                  {row.running && (
                    <ActionDialog
                      trigger="Cancel"
                      triggerVariant="destructive"
                      variant="destructive"
                      title={`Stop copying ${row.expertName}`}
                      description={`Your amount and the results so far, minus the expert's ${row.profitSharePct ?? 0}% profit share on any profit, are paid back: about ${row.running.payout} ${row.assetSymbol}. ${CAPTIONS.statistics}`}
                      action={stopCopyAction}
                      submitLabel="Stop copying"
                      resetOnSuccess={false}
                    >
                      <input type="hidden" name="positionId" value={row.id} />
                    </ActionDialog>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} data-testid="copying-empty"><EmptyState icon={Copy} title="You are not copying anyone yet" description="Pick an expert and copy their trades." action={{ label: "Browse experts", href: "/earn/copy-trading" }} /></td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{CAPTIONS.statistics}</p>
    </div>
  );
}
