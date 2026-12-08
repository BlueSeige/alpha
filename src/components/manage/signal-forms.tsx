import { closeIdeaAction, publishIdeaAction, saveSignalPlanAction } from "@/actions/admin/signals";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { TextareaField } from "@/components/manage/textarea-field";
import { SIGNAL_LIMITS, type SignalPlanAdminRow } from "@/lib/signals/admin";
import { DIRECTION_LABEL, DURATIONS, DURATION_LABEL } from "@/lib/trades/labels";

/** Add (no plan) or edit one signal plan. */
export function SignalPlanForm({ plan }: { plan?: SignalPlanAdminRow }) {
  return (
    <ActionForm action={saveSignalPlanAction} submitLabel={plan ? "Save signal" : "Add signal"} resetOnSuccess={!plan} testId={plan ? `signal-plan-${plan.id}` : "signal-plan-new"}>
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <TextField label="Name" name="name" defaultValue={plan?.name} maxLength={SIGNAL_LIMITS.nameMax} required />
      <TextareaField label="Description" name="description" defaultValue={plan?.description} maxLength={SIGNAL_LIMITS.descriptionMax} rows={2} />
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Price" name="priceUsd" inputMode="decimal" autoComplete="off" defaultValue={plan?.priceUsd} endAdornment={<span className="text-sm font-semibold">USD</span>} className="pr-16" required />
        <TextField label="Length (days)" name="durationDays" inputMode="numeric" autoComplete="off" defaultValue={plan ? String(plan.durationDays) : "30"} required />
        <TextField label="Strength (0-100)" name="strength" inputMode="numeric" autoComplete="off" defaultValue={plan ? String(plan.strength) : ""} required />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="enabled" defaultChecked={plan ? plan.enabled : true} /> Offered to users
      </label>
    </ActionForm>
  );
}

export function PublishIdeaForm({ plans, instruments }: { plans: { id: string; name: string }[]; instruments: { symbol: string; name: string }[] }) {
  return (
    <ActionForm action={publishIdeaAction} submitLabel="Publish idea" testId="publish-idea-form">
      <SelectField label="Signal" name="planId" required defaultValue="">
        <option value="" disabled>Choose a signal</option>
        {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </SelectField>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Instrument" name="symbol" required defaultValue="">
          <option value="" disabled>Choose an instrument</option>
          {instruments.map((i) => <option key={i.symbol} value={i.symbol}>{i.symbol} - {i.name}</option>)}
        </SelectField>
        <SelectField label="Direction" name="direction" defaultValue="BUY">
          {(["BUY", "SELL"] as const).map((d) => <option key={d} value={d}>{DIRECTION_LABEL[d]}</option>)}
        </SelectField>
        <TextField label="Leverage (1-100)" name="leverage" inputMode="numeric" defaultValue="5" autoComplete="off" required />
        <SelectField label="Duration" name="durationSeconds" defaultValue="600">
          {DURATIONS.map((d) => <option key={d} value={d}>{DURATION_LABEL[d]}</option>)}
        </SelectField>
        <TextField label="Take profit (optional)" name="takeProfit" inputMode="decimal" autoComplete="off" />
        <TextField label="Stop loss (optional)" name="stopLoss" inputMode="decimal" autoComplete="off" />
      </div>
      <input type="hidden" name="useTargets" value="on" />
      <TextField label="Visible for (hours)" name="activeHours" inputMode="numeric" defaultValue="24" autoComplete="off" required />
      <TextareaField label="Note" name="note" maxLength={SIGNAL_LIMITS.noteMax} rows={2} />
    </ActionForm>
  );
}

export function CloseIdeaForm({ ideaId }: { ideaId: string }) {
  return (
    <ActionForm action={closeIdeaAction} submitLabel="Close idea" variant="secondary" confirm={{ message: "Close this idea for all buyers?" }} className="w-32">
      <input type="hidden" name="ideaId" value={ideaId} />
    </ActionForm>
  );
}
