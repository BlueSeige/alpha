import Link from "next/link";
import { approveWithdrawalAction, confirmDepositAction, declineDepositAction, declineWithdrawalAction } from "@/actions/admin/transfers";
import { TextField } from "@/components/auth/text-field";
import { ActionDialog } from "@/components/manage/action-dialog";
import { TextareaField } from "@/components/manage/textarea-field";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { METHOD_LABEL, PROVIDERS, STATUS_LABEL, isProvider } from "@/lib/transfers/labels";
import type { QueueRow } from "@/lib/transfers/queue";
import { cn } from "@/lib/utils";

const STATUS_STYLE = { PENDING: "text-amber-400", COMPLETED: "text-emerald-400", DECLINED: "text-destructive" } as const;

function methodLabel(row: QueueRow): string {
  const base = METHOD_LABEL[row.method];
  return row.provider && isProvider(row.provider) ? `${base} (${PROVIDERS[row.provider].label})` : base;
}

/** Where the money goes (withdrawals) or was sent (deposits). */
function Destination({ row }: { row: QueueRow }) {
  if (row.bankDetails) return <pre className="whitespace-pre-wrap break-words font-sans text-sm">{row.bankDetails}</pre>;
  if (row.address) return <p className="break-all font-mono text-xs">{row.network}: {row.address}</p>;
  if (row.bankCountry) return <p className="text-sm">Bank transfer ({row.bankCountry})</p>;
  return null;
}

function Actions({ kind, row }: { kind: "DEPOSIT" | "WITHDRAWAL"; row: QueueRow }) {
  const id = <input type="hidden" name="transferId" value={row.id} />;
  if (kind === "DEPOSIT") {
    return (
      <div className="flex w-40 flex-col gap-2">
        <ActionDialog
          trigger="Confirm"
          title="Confirm deposit"
          description={`Enter the amount you actually received for ${row.reference}. The user's balance is credited with it.`}
          action={confirmDepositAction}
          submitLabel="Confirm deposit"
          resetOnSuccess={false}
        >
          {id}
          <TextField label="Amount received" name="receivedAmount" inputMode="decimal" autoComplete="off" defaultValue={row.amount} endAdornment={<span className="text-sm font-semibold">{row.symbol}</span>} className="pr-16" required />
        </ActionDialog>
        <ActionDialog trigger="Decline" triggerVariant="destructive" title="Decline deposit" description="The user is told the reason. Nothing is credited." action={declineDepositAction} submitLabel="Decline deposit" variant="destructive">
          {id}
          <TextareaField label="Reason" name="reason" required maxLength={500} />
        </ActionDialog>
      </div>
    );
  }
  return (
    <div className="flex w-40 flex-col gap-2">
      <ActionDialog
        trigger="Approve"
        title="Approve withdrawal"
        description={`Approving ${row.reference} confirms you have paid it out. The locked funds are removed and this cannot be undone.`}
        action={approveWithdrawalAction}
        submitLabel="Approve withdrawal"
        resetOnSuccess={false}
      >
        {id}
      </ActionDialog>
      <ActionDialog trigger="Decline" triggerVariant="destructive" title="Decline withdrawal" description="The locked funds return to the user's available balance and they are told the reason." action={declineWithdrawalAction} submitLabel="Decline withdrawal" variant="destructive">
        {id}
        <TextareaField label="Reason" name="reason" required maxLength={500} />
      </ActionDialog>
    </div>
  );
}

function Row({ kind, row }: { kind: "DEPOSIT" | "WITHDRAWAL"; row: QueueRow }) {
  const pending = row.status === "PENDING";
  return (
    <li data-testid={`queue-row-${row.id}`} className="rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="font-medium">{row.reference} <span className="font-normal text-muted-foreground">· {methodLabel(row)}</span></p>
          <p className="text-sm">
            <Link href={`/manage/users/${row.userId}`} className="text-primary hover:underline">{row.userName}</Link>{" "}
            <span className="text-muted-foreground">{row.userEmail}</span>
          </p>
          <p className="text-sm tabular-nums">
            {row.creditedAmount ?? row.amount} {row.symbol} <span className="text-muted-foreground">({formatUsd(row.usdValue)})</span>
            {row.creditedAmount && row.creditedAmount !== row.amount && <span className="ml-2 text-xs text-muted-foreground">claimed {row.amount}</span>}
          </p>
          <Destination row={row} />
          {row.hasProof && (
            <a href={`/api/transfers/${row.id}/proof`} target="_blank" rel="noreferrer" className="text-sm text-primary hover:underline">View proof</a>
          )}
          <p className="text-xs text-muted-foreground">Requested {formatDateTime(row.createdAt)}</p>
        </div>
        {pending ? (
          <Actions kind={kind} row={row} />
        ) : (
          <div className="text-right text-sm">
            <p className={cn("font-medium", STATUS_STYLE[row.status])}>{STATUS_LABEL[row.status]}</p>
            {row.decidedAt && <p className="text-xs text-muted-foreground">{formatDateTime(row.decidedAt)}</p>}
            {row.declineReason && <p className="mt-1 max-w-xs text-xs text-muted-foreground">{row.declineReason}</p>}
          </div>
        )}
      </div>
    </li>
  );
}

export function QueueTable({ kind, pending, decided }: { kind: "DEPOSIT" | "WITHDRAWAL"; pending: QueueRow[]; decided: QueueRow[] }) {
  const noun = kind === "DEPOSIT" ? "deposits" : "withdrawals";
  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-medium">Waiting for review ({pending.length})</h2>
        <ul className="mt-3 space-y-3" data-testid="queue-pending">
          {pending.map((row) => <Row key={row.id} kind={kind} row={row} />)}
          {pending.length === 0 && <li className="rounded-xl border border-border p-6 text-sm text-muted-foreground">No {noun} are waiting.</li>}
        </ul>
      </div>
      <div>
        <h2 className="font-medium">Recently decided</h2>
        <ul className="mt-3 space-y-3" data-testid="queue-decided">
          {decided.map((row) => <Row key={row.id} kind={kind} row={row} />)}
          {decided.length === 0 && <li className="rounded-xl border border-border p-6 text-sm text-muted-foreground">Nothing has been decided yet.</li>}
        </ul>
      </div>
    </div>
  );
}
