import { setReferralRateAction } from "@/actions/admin/plans";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";

export function ReferralRateForm({ pct }: { pct: string }) {
  return (
    <ActionForm action={setReferralRateAction} submitLabel="Save rate" resetOnSuccess={false} testId="referral-rate-form">
      <TextField label="Commission" name="pct" inputMode="decimal" autoComplete="off" defaultValue={pct} endAdornment={<span className="text-sm font-semibold">%</span>} className="pr-12" required />
    </ActionForm>
  );
}
