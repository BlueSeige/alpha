import type { BankDetail } from "@/generated/prisma/client";
import { saveBankDetailAction } from "@/actions/admin/transfers";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { COUNTRIES } from "@/lib/countries";

/** Add (no detail) or edit one country's bank details. */
export function BankDetailForm({ detail }: { detail?: BankDetail }) {
  const countryName = detail ? (COUNTRIES.find((c) => c.code === detail.country)?.name ?? detail.country) : "";
  return (
    <ActionForm
      action={saveBankDetailAction}
      submitLabel={detail ? "Save" : "Add bank details"}
      resetOnSuccess={!detail}
      testId={detail ? `bank-detail-${detail.country}` : "bank-detail-new"}
    >
      {detail ? (
        <>
          <input type="hidden" name="country" value={detail.country} />
          <p className="font-medium">{countryName}</p>
        </>
      ) : (
        <SelectField label="Country" name="country" required defaultValue="">
          <option value="" disabled>Select a country</option>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </SelectField>
      )}
      <TextField label="Recipient name" name="recipientName" defaultValue={detail?.recipientName} maxLength={200} required />
      <TextField label="Recipient address" name="recipientAddress" defaultValue={detail?.recipientAddress} maxLength={200} required />
      <TextField label="Account number" name="accountNumber" defaultValue={detail?.accountNumber} maxLength={200} autoComplete="off" required />
      <TextField label="Routing number" name="routingNumber" defaultValue={detail?.routingNumber} maxLength={200} autoComplete="off" required />
      <TextField label="Bank name" name="bankName" defaultValue={detail?.bankName} maxLength={200} required />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="enabled" defaultChecked={detail ? detail.enabled : true} /> Enabled
      </label>
    </ActionForm>
  );
}
