import { saveEarnProductAction } from "@/actions/admin/earn";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { ArtPicker } from "@/components/manage/art-picker";
import { TextareaField } from "@/components/manage/textarea-field";
import { EARN_LIMITS, type EarnAssetOption } from "@/lib/earn/admin";
import { CYCLES, CYCLE_LABEL, type EarnKindName } from "@/lib/earn/labels";
import type { ProductRow } from "@/lib/earn/queries";

/** Add (no product) or edit one earn product. Editing never changes a position that is already open. */
export function EarnProductForm({ kind, product, assets }: { kind: EarnKindName; product?: ProductRow; assets: EarnAssetOption[] }) {
  const choices = kind === "REAL_ESTATE" || kind === "COPY" ? assets.filter((a) => a.symbol === "USD") : assets.filter((a) => a.symbol !== "USD");
  const copy = kind === "COPY";
  const profile = product?.profile;
  return (
    <ActionForm action={saveEarnProductAction} submitLabel={product ? "Save product" : "Add product"} resetOnSuccess={!product} testId={product ? `earn-product-${product.id}` : "earn-product-new"}>
      <input type="hidden" name="kind" value={kind} />
      {product && <input type="hidden" name="id" value={product.id} />}
      <TextField label="Name" name="name" defaultValue={product?.name} maxLength={EARN_LIMITS.nameMax} required />
      <TextareaField label="Description" name="description" defaultValue={product?.description} maxLength={EARN_LIMITS.descriptionMax} rows={2} />
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField label="Asset" name="assetSymbol" required defaultValue={product?.assetSymbol ?? choices[0]?.symbol ?? ""}>
          {choices.map((a) => <option key={a.symbol} value={a.symbol}>{a.symbol} - {a.name}</option>)}
        </SelectField>
        {!copy && <TextField label="ROI (% over the term)" name="roiPct" inputMode="decimal" autoComplete="off" defaultValue={product?.roiPct} required />}
        {copy && <input type="hidden" name="roiPct" value="0" />}
        {!copy && <TextField label="Term (days)" name="termDays" inputMode="numeric" autoComplete="off" defaultValue={product?.termDays ?? "30"} required />}
        <SelectField label="Cycle (display)" name="cycle" defaultValue={product?.cycle ?? "DAILY"}>
          {CYCLES.map((c) => <option key={c} value={c}>{CYCLE_LABEL[c]}</option>)}
        </SelectField>
        <TextField label={kind === "REAL_ESTATE" ? "Price per share (the minimum)" : copy ? "Minimum startup" : "Minimum"} name="minAmount" inputMode="decimal" autoComplete="off" defaultValue={product?.minAmount} required />
        <TextField label="Maximum (optional)" name="maxAmount" inputMode="decimal" autoComplete="off" defaultValue={product?.maxAmount ?? ""} />
        <TextField label="Order" name="sortOrder" inputMode="numeric" autoComplete="off" defaultValue={String(product?.sortOrder ?? 0)} />
      </div>
      {kind === "MINING" && <TextField label="Hashrate (GH/s per unit, display only)" name="hashrateGhsPerUnit" inputMode="decimal" autoComplete="off" defaultValue={product?.hashrateGhsPerUnit ?? ""} />}
      {kind === "REAL_ESTATE" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField label="Shares on offer" name="totalUnits" inputMode="numeric" autoComplete="off" defaultValue={product?.totalUnits?.toString() ?? ""} required />
          <TextField label="Strategy" name="strategy" defaultValue={product?.strategy ?? ""} maxLength={EARN_LIMITS.textMax} />
          <TextField label="Location" name="location" defaultValue={product?.location ?? ""} maxLength={EARN_LIMITS.textMax} />
        </div>
      )}
      {copy && (
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField label="Handle" name="handle" defaultValue={profile?.handle} maxLength={30} required />
          <TextField label="Followers" name="followers" inputMode="numeric" autoComplete="off" defaultValue={String(profile?.followers ?? 0)} required />
          <TextField label="Win rate (%)" name="winRatePct" inputMode="decimal" autoComplete="off" defaultValue={String(profile?.winRatePct ?? 0)} required />
          <TextField label="Profit share (%)" name="profitSharePct" inputMode="decimal" autoComplete="off" defaultValue={String(profile?.profitSharePct ?? 0)} required />
          <TextField label="Wins" name="wins" inputMode="numeric" autoComplete="off" defaultValue={String(profile?.wins ?? 0)} required />
          <TextField label="Losses" name="losses" inputMode="numeric" autoComplete="off" defaultValue={String(profile?.losses ?? 0)} required />
          <TextField label="Trades" name="trades" inputMode="numeric" autoComplete="off" defaultValue={String(profile?.trades ?? 0)} required />
        </div>
      )}
      {(copy || kind === "REAL_ESTATE") && <ArtPicker kind={kind} value={product?.art} imageId={product?.imageId} />}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="enabled" defaultChecked={product ? product.enabled : true} /> Offered to users
      </label>
    </ActionForm>
  );
}
