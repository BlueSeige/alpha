import { clearAddressAction, saveAddressAction } from "@/actions/admin/wallets";
import { ActionForm } from "@/components/manage/action-form";
import { Input } from "@/components/ui/input";
import type { AddressSlot } from "@/lib/admin/wallets";

/** One editable row per asset and network. With userId set, rows are that user's overrides on top of the global address. */
export function AddressTable({ slots, userId }: { slots: AddressSlot[]; userId?: string }) {
  return (
    <div className="space-y-3" data-testid="address-table">
      {slots.map((s) => (
        <div key={`${s.symbol}:${s.network}:${s.mode}`} className="rounded-xl border border-border p-4" data-testid={`slot-${s.symbol}-${s.network}`}>
          <div className="mb-3 flex items-center justify-between">
            <p className="font-medium">
              {s.symbol} <span className="text-muted-foreground">on {s.networkLabel}</span>
            </p>
            <p className="text-xs text-muted-foreground">
              {s.source === "none" ? "Not set" : s.source === "user" ? "User override" : userId ? "Using the global address" : "Global address"}
            </p>
          </div>
          <ActionForm action={saveAddressAction} submitLabel="Save address" resetOnSuccess={false}>
            <input type="hidden" name="symbol" value={s.symbol} />
            <input type="hidden" name="network" value={s.network} />
            <input type="hidden" name="mode" value={s.mode} />
            <input type="hidden" name="userId" value={userId ?? ""} />
            <Input name="address" aria-label={`${s.symbol} ${s.networkLabel} address`} defaultValue={s.address ?? ""} placeholder="Wallet address" className="h-11 bg-background font-mono text-xs" />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="enabled" defaultChecked={s.source === "none" ? true : s.enabled} /> Enabled
            </label>
          </ActionForm>
          {userId && s.source === "user" && (
            <ActionForm action={clearAddressAction} submitLabel="Remove override" variant="secondary" resetOnSuccess={false} className="mt-3">
              <input type="hidden" name="symbol" value={s.symbol} />
              <input type="hidden" name="network" value={s.network} />
              <input type="hidden" name="mode" value={s.mode} />
              <input type="hidden" name="userId" value={userId} />
            </ActionForm>
          )}
        </div>
      ))}
    </div>
  );
}
