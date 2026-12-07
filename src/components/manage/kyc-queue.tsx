import Link from "next/link";
import { approveKycAction, rejectKycAction } from "@/actions/admin/kyc";
import { ActionDialog } from "@/components/manage/action-dialog";
import { TextareaField } from "@/components/manage/textarea-field";
import { formatDateTime } from "@/lib/admin/format";
import { KYC_DOC_LABEL, KYC_SIDE_LABEL, KYC_STATUS_LABEL } from "@/lib/kyc/labels";
import type { KycQueueRow } from "@/lib/kyc/review";
import { cn } from "@/lib/utils";

const STATUS_STYLE = { PENDING: "text-amber-400", APPROVED: "text-emerald-400", REJECTED: "text-destructive" } as const;

function Row({ row }: { row: KycQueueRow }) {
  const pending = row.status === "PENDING";
  const id = <input type="hidden" name="submissionId" value={row.id} />;
  return (
    <li data-testid={`kyc-row-${row.id}`} className="rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="font-medium">{KYC_DOC_LABEL[row.docType]}</p>
          <p className="text-sm">
            <Link href={`/manage/users/${row.userId}`} className="text-primary hover:underline">{row.userName}</Link>{" "}
            <span className="text-muted-foreground">{row.userEmail}</span>
          </p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {row.sides.map((side) => (
              <li key={side}>
                <a href={`/api/kyc/${row.id}/${side}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                  View {KYC_SIDE_LABEL[side].toLowerCase()}
                </a>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Submitted {formatDateTime(row.createdAt)}</p>
        </div>
        {pending ? (
          <div className="flex w-40 flex-col gap-2">
            <ActionDialog
              trigger="Approve"
              title="Approve identity"
              description={`${row.userName} becomes Verified and is notified.`}
              action={approveKycAction}
              submitLabel="Approve identity"
              resetOnSuccess={false}
            >
              {id}
            </ActionDialog>
            <ActionDialog trigger="Decline" triggerVariant="destructive" title="Decline identity" description="The user is told the reason and can submit again." action={rejectKycAction} submitLabel="Decline identity" variant="destructive">
              {id}
              <TextareaField label="Reason" name="reason" required maxLength={500} />
            </ActionDialog>
          </div>
        ) : (
          <div className="text-right text-sm">
            <p className={cn("font-medium", STATUS_STYLE[row.status])}>{KYC_STATUS_LABEL[row.status]}</p>
            {row.decidedAt && <p className="text-xs text-muted-foreground">{formatDateTime(row.decidedAt)}</p>}
            {row.rejectReason && <p className="mt-1 max-w-xs text-xs text-muted-foreground">{row.rejectReason}</p>}
          </div>
        )}
      </div>
    </li>
  );
}

export function KycQueue({ pending, decided }: { pending: KycQueueRow[]; decided: KycQueueRow[] }) {
  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-medium">Waiting for review ({pending.length})</h2>
        <ul className="mt-3 space-y-3" data-testid="kyc-pending">
          {pending.map((row) => <Row key={row.id} row={row} />)}
          {pending.length === 0 && <li className="rounded-xl border border-border p-6 text-sm text-muted-foreground">No verifications are waiting.</li>}
        </ul>
      </div>
      <div>
        <h2 className="font-medium">Recently decided</h2>
        <ul className="mt-3 space-y-3" data-testid="kyc-decided">
          {decided.map((row) => <Row key={row.id} row={row} />)}
          {decided.length === 0 && <li className="rounded-xl border border-border p-6 text-sm text-muted-foreground">Nothing has been decided yet.</li>}
        </ul>
      </div>
    </div>
  );
}
