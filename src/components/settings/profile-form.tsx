"use client";

import { updateProfileAction } from "@/actions/settings";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import type { Country } from "@/lib/countries";

type Props = { countries: Country[]; values: { firstName: string; lastName: string; country: string; phone: string } };

export function ProfileForm({ countries, values }: Props) {
  return (
    <ActionForm action={updateProfileAction} submitLabel="Save changes" resetOnSuccess={false} testId="profile-form">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="First name" name="firstName" autoComplete="given-name" defaultValue={values.firstName} required maxLength={60} />
        <TextField label="Last name" name="lastName" autoComplete="family-name" defaultValue={values.lastName} required maxLength={60} />
      </div>
      <SelectField label="Country" name="country" defaultValue={values.country}>
        {countries.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name}
          </option>
        ))}
      </SelectField>
      <TextField label="Phone number" name="phone" type="tel" autoComplete="tel" defaultValue={values.phone} placeholder="+15551234567" required />
      <p className="-mt-2 text-xs text-muted-foreground">Include the country code, for example +15551234567.</p>
    </ActionForm>
  );
}
