import Link from "next/link";
import { serviceAdjustAction, setTradingProgressAction, upgradeAccountAction, verifyAccountAction } from "@/actions/admin/account";
import { addDepositAction, generateHistoryAction, resetDemoAction, resetUserBalancesAction } from "@/actions/admin/funding";
import { sendEmailAction, sendNotificationAction, sendBillingAction, generatePdfAction } from "@/actions/admin/messaging";
import { setRestrictionAction, setVerificationAction } from "@/actions/admin/restrictions";
import { fixTradeAction } from "@/actions/admin/trades";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionDialog } from "@/components/manage/action-dialog";
import { TextareaField } from "@/components/manage/textarea-field";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";
import { BILLS } from "@/lib/admin/billing";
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
        <ActionDialog trigger="Send billing document" title="Send billing document" description="A formatted PDF of the chosen document, attached to a notification." action={sendBillingAction} submitLabel="Send document">
          {hidden}
          <SelectField label="Document" name="bill" defaultValue={BILLS[0].key}>
            {BILLS.map((bill) => (
              <option key={bill.key} value={bill.key}>{bill.name} — {bill.summary}</option>
            ))}
          </SelectField>
        </ActionDialog>
        <ActionDialog trigger="Generate PDF" title="Generate PDF" description="Turns the text entered here into a formatted one-page PDF, attached to a notification." action={generatePdfAction} submitLabel="Generate and send">
          {hidden}
          <TextField label="Title" name="title" required maxLength={100} />
          <TextareaField label="Content" name="body" required maxLength={10000} />
        </ActionDialog>
        <ActionDialog trigger="Add deposit" title="Add deposit" description="Records a deposit of the amount entered on the user's live account. No payment is processed." action={addDepositAction} submitLabel="Record deposit">
          {hidden}
          <TextField label="Amount (USD)" name="amount" inputMode="decimal" autoComplete="off" placeholder="0.01" required />
          <TextareaField label="Reason" name="reason" maxLength={500} />
        </ActionDialog>
        <ActionDialog
          trigger="Reset balances"
          title="Reset balances"
          description="Sets every available balance of both accounts to zero. Locked funds of open trades are kept."
          action={resetUserBalancesAction}
          submitLabel="Reset balances"
          variant="destructive"
          confirm={{ message: `Reset all available balances of ${detail.name}?` }}
        >
          {hidden}
          <TextareaField label="Reason" name="reason" maxLength={500} />
        </ActionDialog>
        <ActionDialog trigger="Generate history" title="Generate history" description="Fills the live account with a plausible transaction history, backdated over the past month, so it does not look new." action={generateHistoryAction} submitLabel="Generate">
          {hidden}
          <TextareaField label="Reason" name="reason" maxLength={500} />
        </ActionDialog>
        {detail.recentTrades.length > 0 && (
          <ActionDialog trigger="Fix trade" title="Fix trade" description="Corrects the recorded result of one of the user's trades. An open trade keeps running with the corrected result." action={fixTradeAction} submitLabel="Apply correction">
            {hidden}
            <SelectField label="Trade" name="tradeId" defaultValue={detail.recentTrades[0].id}>
              {detail.recentTrades.map((trade) => (
                <option key={trade.id} value={trade.id}>
                  {trade.reference} — {trade.status === "OPEN" ? "open" : "closed"} · {trade.stake} USD
                </option>
              ))}
            </SelectField>
            <TextField label="Corrected result (USD)" name="pnl" inputMode="decimal" autoComplete="off" placeholder="0.01" required />
            <TextareaField label="Reason" name="reason" maxLength={500} />
          </ActionDialog>
        )}
        <ActionDialog trigger="Adjust service" title="Adjust service" description="Extends the term the user's plan runs until, by the number of days given." action={serviceAdjustAction} submitLabel="Extend service">
          {hidden}
          <TextField label="Extend by (days)" name="days" type="number" min={1} max={365} step={1} defaultValue="30" required />
          {detail.planExpiresAt && <p className="text-sm text-muted-foreground">Currently until {detail.planExpiresAt.toDateString()}.</p>}
        </ActionDialog>
        <ActionDialog trigger="Upgrade account" title="Upgrade account" description="Sets the user's plan and gives it a full term from today. No payment is taken." action={upgradeAccountAction} submitLabel="Upgrade">
          {hidden}
          <SelectField label="Plan" name="plan" defaultValue={detail.plan}>
            <option value="STARTER">Starter</option>
            <option value="PRIME">Prime</option>
          </SelectField>
        </ActionDialog>
        <ActionDialog trigger="Set trading progress" title="Set trading progress" description="The percentage shown as the trading progress bar on the user's dashboard." action={setTradingProgressAction} submitLabel="Save" resetOnSuccess={false}>
          {hidden}
          <TextField label="Progress (%)" name="progress" type="number" min={0} max={100} step={1} defaultValue={String(detail.tradingProgress)} required />
        </ActionDialog>
        <ActionDialog trigger="Verify account" title="Verify account" description="Marks the account as verified in one step." action={verifyAccountAction} submitLabel="Verify account">
          {hidden}
          <TextareaField label="Reason" name="reason" maxLength={500} />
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
