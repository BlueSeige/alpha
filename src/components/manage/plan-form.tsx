import { updatePlanAction } from "@/actions/admin/plans";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { TextareaField } from "@/components/manage/textarea-field";
import type { PlanAdminRow } from "@/lib/plans/admin";
import { PLAN_LIMITS } from "@/lib/plans/labels";

/** Edit one plan ("level"). Starter stays free and always on, so only its name and features are editable. */
export function PlanForm({ plan }: { plan: PlanAdminRow }) {
  const paid = plan.plan !== "STARTER";
  return (
    <ActionForm action={updatePlanAction} submitLabel="Save plan" resetOnSuccess={false} testId={`plan-form-${plan.plan}`}>
      <input type="hidden" name="plan" value={plan.plan} />
      <TextField label="Name" name="name" defaultValue={plan.name} maxLength={PLAN_LIMITS.nameMax} required />
      {paid ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Price" name="priceUsd" inputMode="decimal" autoComplete="off" defaultValue={plan.priceUsd} endAdornment={<span className="text-sm font-semibold">USD</span>} className="pr-16" required />
          <TextField label="Length (days)" name="durationDays" inputMode="numeric" autoComplete="off" defaultValue={String(plan.durationDays)} required />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Starter is free and always available.</p>
      )}
      <TextareaField label="Features (one per line)" name="features" defaultValue={plan.features.join("\n")} rows={5} />
      {paid && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="enabled" defaultChecked={plan.enabled} /> Offered to users
        </label>
      )}
    </ActionForm>
  );
}
