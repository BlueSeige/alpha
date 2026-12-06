import { updateProfileAction } from "@/actions/admin/users";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";
import { formatDateTime } from "@/lib/admin/format";
import { COUNTRIES } from "@/lib/countries";

export default async function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { detail } = await loadDetail(id);
  return (
    <section>
      <h2 className="text-lg font-semibold">Profile</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Joined {formatDateTime(detail.createdAt)}. Account currency and referral code are fixed at sign-up.
      </p>
      <ActionForm action={updateProfileAction} submitLabel="Save" resetOnSuccess={false} className="mt-6">
        <input type="hidden" name="userId" value={detail.id} />
        <TextField label="First name" name="firstName" defaultValue={detail.firstName} />
        <TextField label="Last name" name="lastName" defaultValue={detail.lastName} />
        <SelectField label="Country" name="country" defaultValue={detail.country}>
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>{c.name}</option>
          ))}
        </SelectField>
        <TextField label="Phone number (with country code, for example +442071234567)" name="phone" defaultValue={detail.phone} />
      </ActionForm>
    </section>
  );
}
