import { StatusPill } from "@/components/ui/status-pill";
import { Inbox } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import Link from "next/link";
import { approveCardAction, declineCardAction, freezeCardAction, unfreezeCardAction } from "@/actions/admin/cards";
import { ActionDialog } from "@/components/manage/action-dialog";
import { TextareaField } from "@/components/manage/textarea-field";
import { formatDateTime } from "@/lib/admin/format";
import { CARD_STATUS_LABEL, maskCard } from "@/lib/cards/labels";
import type { CardQueueRow } from "@/lib/cards";

function Who({ row }: { row: CardQueueRow }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="font-medium">{row.holderName} <span className="font-mono text-sm text-muted-foreground">{maskCard(row.last4)}</span></p>
      <p className="text-sm">
        <Link href={`/manage/users/${row.userId}`} className="text-primary hover:underline">{row.userName}</Link>{" "}
        <span className="text-muted-foreground">{row.userEmail}</span>
      </p>
      <p className="text-xs text-muted-foreground">Requested {formatDateTime(row.requestedAt)}</p>
    </div>
  );
}

function Row({ row }: { row: CardQueueRow }) {
  const id = <input type="hidden" name="cardId" value={row.id} />;
  return (
    <li data-testid={`card-row-${row.id}`} className="row-in rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Who row={row} />
        {row.status === "REQUESTED" && (
          <div className="flex w-40 flex-col gap-2">
            <ActionDialog trigger="Approve" title="Approve card" description={`${row.userName} gets a display-only card and is notified. No card number or CVV is created.`} action={approveCardAction} submitLabel="Approve card" resetOnSuccess={false}>
              {id}
            </ActionDialog>
            <ActionDialog trigger="Decline" triggerVariant="destructive" title="Decline card" description="The user is told the reason and can request again." action={declineCardAction} submitLabel="Decline card" variant="destructive">
              {id}
              <TextareaField label="Reason" name="reason" required maxLength={500} />
            </ActionDialog>
          </div>
        )}
        {row.status === "ACTIVE" && (
          <div className="w-40">
            <ActionDialog trigger="Freeze" title="Freeze card" description="The user is notified and cannot unfreeze this card themselves." action={freezeCardAction} submitLabel="Freeze card" variant="destructive">
              {id}
              <TextareaField label="Reason" name="reason" required maxLength={500} />
            </ActionDialog>
          </div>
        )}
        {row.status === "FROZEN" && (
          <div className="flex w-40 flex-col items-end gap-2">
            <StatusPill status="FROZEN" label={row.frozenByAdmin ? "Frozen by admin" : "Frozen by owner"} />
            <ActionDialog trigger="Unfreeze" title="Unfreeze card" description="The user is notified." action={unfreezeCardAction} submitLabel="Unfreeze card">
              {id}
              <TextareaField label="Reason" name="reason" required maxLength={500} />
            </ActionDialog>
          </div>
        )}
        {(row.status === "DECLINED" || row.status === "CANCELLED") && (
          <div className="text-right text-sm">
            <StatusPill status={row.status} label={CARD_STATUS_LABEL[row.status]} />
            {row.declineReason && <p className="mt-1 max-w-xs text-xs text-muted-foreground">{row.declineReason}</p>}
          </div>
        )}
      </div>
    </li>
  );
}

function Group({ title, rows, empty, testId }: { title: string; rows: CardQueueRow[]; empty: string; testId: string }) {
  return (
    <div>
      <h2 className="font-medium">{title}</h2>
      <ul className="mt-3 space-y-3" data-testid={testId}>
        {rows.map((row) => <Row key={row.id} row={row} />)}
        {rows.length === 0 && <li className="rounded-xl border border-border"><EmptyState icon={Inbox} title={empty} /></li>}
      </ul>
    </div>
  );
}

export function CardQueue({ pending, issued, closed }: { pending: CardQueueRow[]; issued: CardQueueRow[]; closed: CardQueueRow[] }) {
  return (
    <div className="space-y-8">
      <Group title={`Waiting for review (${pending.length})`} rows={pending} empty="No card requests are waiting." testId="card-pending" />
      <Group title="Issued cards" rows={issued} empty="No cards have been issued." testId="card-issued" />
      <Group title="Declined and cancelled" rows={closed} empty="Nothing here yet." testId="card-closed" />
    </div>
  );
}
