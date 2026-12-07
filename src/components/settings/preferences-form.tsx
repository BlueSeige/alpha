"use client";

import { updatePreferencesAction } from "@/actions/settings";
import { SelectField } from "@/components/auth/select-field";
import { ActionForm } from "@/components/manage/action-form";
import { LANGUAGES } from "@/lib/settings/labels";

type Props = { values: { language: string; popupNotices: boolean; marketingEmails: boolean } };

function Toggle({ name, label, hint, defaultChecked }: { name: string; label: string; hint: string; defaultChecked: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-1 size-4 accent-primary" />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-sm text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

export function PreferencesForm({ values }: Props) {
  return (
    <ActionForm action={updatePreferencesAction} submitLabel="Save preferences" resetOnSuccess={false} testId="preferences-form">
      <SelectField label="Language" name="language" defaultValue={values.language}>
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </SelectField>
      <Toggle name="popupNotices" label="Pop-up notices" hint="Show new messages from us as a pop-up. They always stay in your notifications." defaultChecked={values.popupNotices} />
      <Toggle name="marketingEmails" label="Product emails" hint="Occasional news and offers by email." defaultChecked={values.marketingEmails} />
    </ActionForm>
  );
}
