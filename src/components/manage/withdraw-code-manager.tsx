import { createWithdrawalCodeAction, emailWithdrawalCodeAction, setWithdrawalCodeEnabledAction } from "@/actions/admin/transfers";
import { TextField } from "@/components/auth/text-field";
import { ActionDialog } from "@/components/manage/action-dialog";
import { ActionForm } from "@/components/manage/action-form";
import { Badge } from "@/components/ui/badge";
import type { WithdrawalCodeView } from "@/lib/transfers/codes";

const statusBadge = (code: WithdrawalCodeView) =>
  code.usedAt ? <Badge variant="secondary">Used</Badge> : code.enabled ? <Badge>Available</Badge> : <Badge variant="outline">Disabled</Badge>;

/** The withdrawal codes panel of /manage/withdrawals: prepare a code, then see and hand out what exists. */
export function WithdrawCodeManager({ codes }: { codes: WithdrawalCodeView[] }) {
  return (
    <div className="space-y-4" data-testid="withdraw-codes">
      <div className="rounded-xl border border-border p-4">
        <h2 className="font-medium">Prepare a withdrawal code</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Every withdrawal request must carry a valid code, and each code works once. Prepare one, then give it to the user by support chat or email. Leave the code empty to have one generated.
        </p>
        <ActionForm action={createWithdrawalCodeAction} submitLabel="Create code" className="mt-4" testId="withdraw-code-create">
          <TextField label="Code" name="code" placeholder="Leave empty to generate" autoComplete="off" spellCheck={false} />
          <TextField label="Label" name="label" placeholder="e.g. March payouts" autoComplete="off" />
          <TextField label="Assign to" name="userEmail" placeholder="user@example.com — only that user can use the code" autoComplete="off" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="enabled" defaultChecked /> Enabled
          </label>
        </ActionForm>
      </div>
      <div className="space-y-2" data-testid="withdraw-codes-list">
        {codes.length === 0 && <p className="text-sm text-muted-foreground">No codes yet.</p>}
        {codes.map((code) => (
          <div key={code.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4" data-testid={`withdraw-code-${code.id}`}>
            <div className="min-w-0">
              <p className="font-mono text-sm font-semibold" data-testid={`withdraw-code-value-${code.id}`}>{code.code}</p>
              <p className="text-sm text-muted-foreground">
                {[code.label || null, code.assignedTo ? `for ${code.assignedTo}` : "for any user", code.usedAt ? `used by ${code.usedBy ?? "a user"}` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {statusBadge(code)}
              {!code.usedAt && (
                <>
                  <ActionDialog
                    trigger="Email"
                    title="Email the code"
                    description={`Sends ${code.code} by email.`}
                    action={emailWithdrawalCodeAction}
                    submitLabel="Send email"
                    triggerVariant="outline"
                  >
                    <input type="hidden" name="id" value={code.id} />
                    <TextField label="Send to (optional)" name="email" placeholder={code.assignedTo ?? "user@example.com"} autoComplete="off" />
                  </ActionDialog>
                  <ActionDialog
                    trigger={code.enabled ? "Disable" : "Enable"}
                    title={code.enabled ? "Disable the code" : "Enable the code"}
                    description={code.enabled ? `Users cannot withdraw with ${code.code} while it is disabled.` : `${code.code} becomes usable again.`}
                    action={setWithdrawalCodeEnabledAction}
                    submitLabel={code.enabled ? "Disable" : "Enable"}
                    triggerVariant="outline"
                  >
                    <input type="hidden" name="id" value={code.id} />
                    <input type="hidden" name="enabled" value={code.enabled ? "off" : "on"} />
                  </ActionDialog>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}