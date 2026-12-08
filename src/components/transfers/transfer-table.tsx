import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { METHOD_LABEL, PROVIDERS, STATUS_LABEL, isProvider } from "@/lib/transfers/labels";
import type { TransferRow } from "@/lib/transfers/queries";
import { ArrowDownToLine, ArrowUpFromLine, SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusPill } from "@/components/ui/status-pill";

const th = "px-4 py-3 font-medium";

function methodLabel(row: TransferRow): string {
  const base = METHOD_LABEL[row.method];
  return row.provider && isProvider(row.provider) ? `${base} (${PROVIDERS[row.provider].label})` : base;
}

export function TransferTable({ rows, kind, filtered }: { rows: TransferRow[]; kind: "DEPOSIT" | "WITHDRAWAL"; filtered: boolean }) {
  const noun = kind === "DEPOSIT" ? "deposits" : "withdrawals";
  return (
    <div className="overflow-x-auto">
      <table className="stack-table w-full text-left text-sm" data-testid={`${noun}-table`}>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className={th}>Date</th>
            <th className={th}>Reference</th>
            <th className={th}>Method</th>
            <th className={th}>Type</th>
            <th className={`${th} text-right`}>Amount</th>
            <th className={`${th} text-right`}>Total (USD)</th>
            <th className={th}>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="row-in border-t border-border" data-testid={`transfer-${row.reference}`}>
              <td data-label="Date" className="px-4 py-3 text-muted-foreground">{formatDateTime(row.createdAt)}</td>
              <td data-label="Reference" className="px-4 py-3 font-mono text-xs">{row.reference}</td>
              <td data-label="Method" className="px-4 py-3">{methodLabel(row)}</td>
              <td data-label="Type" className="px-4 py-3">{row.assetKind === "FIAT" ? "Fiat" : "Crypto"}</td>
              <td data-label="Amount" className="px-4 py-3 text-right tabular-nums"><HideableAmount>{row.amount} {row.symbol}</HideableAmount></td>
              <td data-label="Total (USD)" className="px-4 py-3 text-right tabular-nums"><HideableAmount>{formatUsd(row.usdValue)}</HideableAmount></td>
              <td data-label="Status" className="px-4 py-3">
                <StatusPill status={row.status} label={STATUS_LABEL[row.status]} />
                {row.status === "DECLINED" && row.declineReason && <p className="mt-0.5 max-w-xs text-xs text-muted-foreground">{row.declineReason}</p>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && (
        <EmptyState
          icon={filtered ? SearchX : kind === "DEPOSIT" ? ArrowDownToLine : ArrowUpFromLine}
          title={filtered ? `No ${noun} match your search` : `You have not made any ${noun} yet`}
          description={filtered ? "Try a different reference or amount." : kind === "DEPOSIT" ? "Your deposits and their review status appear here." : "Your withdrawal requests and their review status appear here."}
          action={filtered ? undefined : { label: kind === "DEPOSIT" ? "Make a deposit" : "Request a withdrawal", href: kind === "DEPOSIT" ? "/deposit" : "/withdraw" }}
        />
      )}
    </div>
  );
}
