import { changeEmailAction, sendPasswordResetAction } from "@/actions/admin/users";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";

export default async function SecurityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { detail } = await loadDetail(id);
  return (
    <section className="space-y-10">
      <div>
        <h2 className="text-lg font-semibold">Security</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Passwords are stored as one-way hashes. They are never shown and staff cannot set them. To help a user in, send them a reset email.
        </p>
      </div>
      <div>
        <h3 className="font-medium">Two-factor authentication</h3>
        <p className="mt-1 text-sm text-muted-foreground" data-testid="two-factor-status">
          Two-factor: {detail.twoFactorEnabled ? "on" : "off"}. Read only: staff cannot change or reset it.
        </p>
      </div>
      <div>
        <h3 className="font-medium">Password reset</h3>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">Emails {detail.email} a link that expires in one hour.</p>
        <ActionForm action={sendPasswordResetAction} submitLabel="Send password reset email" variant="secondary" resetOnSuccess={false}>
          <input type="hidden" name="userId" value={detail.id} />
        </ActionForm>
      </div>
      <div>
        <h3 className="font-medium">Email address</h3>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">
          Both the old and the new address are told about the change. It is recorded in the audit log.
        </p>
        <ActionForm
          action={changeEmailAction}
          submitLabel="Change email"
          resetOnSuccess={false}
          confirm={{ message: "Change the email address to {email}?" }}
        >
          <input type="hidden" name="userId" value={detail.id} />
          <TextField label="New email address" name="email" type="email" defaultValue={detail.email} />
        </ActionForm>
      </div>
    </section>
  );
}
