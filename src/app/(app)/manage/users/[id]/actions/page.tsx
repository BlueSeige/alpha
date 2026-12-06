import Link from "next/link";
import { resetDemoAction } from "@/actions/admin/funding";
import { sendEmailAction, sendNotificationAction } from "@/actions/admin/messaging";
import { setRestrictionAction, setVerificationAction } from "@/actions/admin/restrictions";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionDialog } from "@/components/manage/action-dialog";
import { TextareaField } from "@/components/manage/textarea-field";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";
import type { RestrictionKind } from "@/generated/prisma/enums";

const RESTRICTIONS: { kind: RestrictionKind; on: string; off: string; hint: string }[] = [
  { kind: "SUSPENDED", on: "Suspend user", off: "Unsuspend user", hint: "A suspended user cannot sign in. Their sessions end now." },
  { kind: "WITHDRAWALS_LOCKED", on: "Lock withdrawals", off: "Unlock withdrawals", hint: "The user sees the reason on the Withdraw page." },
  { kind: "TRADING_LOCKED", on: "Lock trading", off: "Unlock trading", hint: "The user sees the reason on the Trade page." },
];

export default async function ActionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { detail } = await loadDetail(id);
  const active = new Set(detail.restrictions.map((r) => r.kind));
  const hidden = <input type="hidden" name="userId" value={detail.id} />;
  const reason = <TextareaField label="Reason" name="reason" required maxLength={500} />;

  return (
    <section>
      <h2 className="text-lg font-semibold">Actions</h2>
      <p className="mt-1 text-sm text-muted-foreground">Every action here is recorded in the audit log with your name.</p>
      <div className="mt-6 space-y-2">
        <ActionDialog trigger="Send notification" title="Send notification" description="Appears in the user's notifications and on the bell." action={sendNotificationAction} submitLabel="Send">
          {hidden}
          <TextField label="Title" name="title" required maxLength={100} />
          <TextareaField label="Message" name="body" required maxLength={2000} />
        </ActionDialog>
        <ActionDialog trigger="Send pop-up message" title="Send pop-up message" description="Shown once, as a dialog, the next time the user opens the app." action={sendNotificationAction} submitLabel="Send pop-up">
          {hidden}
          <input type="hidden" name="popup" value="1" />
          <TextField label="Title" name="title" required maxLength={100} />
          <TextareaField label="Message" name="body" required maxLength={2000} />
        </ActionDialog>
        <ActionDialog trigger="Send email" title="Send email" description={`Sends now to ${detail.email}.`} action={sendEmailAction} submitLabel="Send email">
          {hidden}
          <TextField label="Email subject" name="subject" required maxLength={150} />
          <TextareaField label="Email content" name="body" required maxLength={10000} />
        </ActionDialog>
        <ActionDialog trigger="Set verification status" title="Verification status" description={`Currently ${detail.verificationStatus.toLowerCase()}.`} action={setVerificationAction} submitLabel="Save" resetOnSuccess={false}>
          {hidden}
          <SelectField label="Status" name="status" defaultValue={detail.verificationStatus}>
            <option value="UNVERIFIED">Unverified</option>
            <option value="PENDING">Pending</option>
            <option value="VERIFIED">Verified</option>
          </SelectField>
          {reason}
        </ActionDialog>
        <ActionDialog
          trigger="Reset demo balance"
          title="Reset demo balance"
          description="Sets every asset in the demo account to zero. The real account is not touched."
          action={resetDemoAction}
          submitLabel="Reset demo account"
          variant="destructive"
          confirm={{ message: `This clears the whole demo account of ${detail.name}.` }}
        >
          {hidden}
          {reason}
        </ActionDialog>
        {detail.role === "ADMIN" ? (
          <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
            Administrator accounts cannot be suspended or locked from the console.
          </p>
        ) : (
          RESTRICTIONS.map((r) => {
            const on = active.has(r.kind);
            return (
              <ActionDialog
                key={r.kind}
                trigger={on ? r.off : r.on}
                title={on ? r.off : r.on}
                description={r.hint}
                action={setRestrictionAction}
                submitLabel={on ? r.off : r.on}
                variant={on ? "secondary" : "destructive"}
                triggerVariant={on ? "secondary" : "destructive"}
                confirm={on ? undefined : { message: `${r.on} for ${detail.name}?` }}
              >
                {hidden}
                <input type="hidden" name="kind" value={r.kind} />
                <input type="hidden" name="op" value={on ? "off" : "on"} />
                {reason}
              </ActionDialog>
            );
          })
        )}
        <Link href={`/view/${detail.id}/dashboard`} prefetch={false} className="flex h-10 items-center justify-between rounded-lg bg-secondary px-4 text-sm font-medium hover:bg-secondary/80">
          View as user (read-only)
        </Link>
      </div>
    </section>
  );
}
