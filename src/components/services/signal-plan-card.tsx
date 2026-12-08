import Link from "next/link";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { purchaseSignalAction } from "@/actions/signals";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { Notice } from "@/components/ui/notice";
import { formatUsd } from "@/lib/admin/format";
import { dec } from "@/lib/ledger/decimal";
import type { SignalPlanCard as Plan } from "@/lib/signals/queries";
import { cn } from "@/lib/utils";

const TICKS = 10;
export const strengthTone = (pct: number) => (pct < 34 ? "text-destructive" : pct < 67 ? "text-amber-400" : "text-emerald-400");
const tickTone = (pct: number) => (pct < 34 ? "bg-destructive" : pct < 67 ? "bg-amber-400" : "bg-emerald-400");

/** Ten thin ticks, filled up to the strength. */
export function StrengthTicks({ pct }: { pct: number }) {
  const lit = Math.round((pct / 100) * TICKS);
  return (
    <span className="inline-flex h-4 items-end gap-0.5" role="img" aria-label={`Strength ${pct}%`}>
      {Array.from({ length: TICKS }, (_, i) => (
        <span key={i} className={cn("h-4 w-0.5 rounded-full", i < lit ? tickTone(pct) : "bg-muted-foreground/30")} />
      ))}
    </span>
  );
}

type Props = { plan: Plan; balanceUsd: string; blockedReason: string | null; isAdmin: boolean };

export function SignalPlanCard({ plan, balanceUsd, blockedReason, isAdmin }: Props) {
  const affordable = dec(balanceUsd).gte(plan.priceUsd);
  return (
    <section className="rounded-2xl border border-border bg-card p-6" data-testid={`signal-${plan.id}`}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg font-semibold">{plan.name}</h3>
        {isAdmin && <Link href="/manage/services/signals" className="text-sm font-medium text-primary hover:underline">Edit</Link>}
      </div>
      {plan.description && <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p>}
      <dl className="mt-4 divide-y divide-border text-sm">
        <div className="flex items-center justify-between py-3"><dt className="text-muted-foreground">Signal price</dt><dd className="font-semibold">{formatUsd(plan.priceUsd)}</dd></div>
        <div className="flex items-center justify-between py-3">
          <dt className="text-muted-foreground">Signal strength</dt>
          <dd className="flex items-center gap-2 font-semibold"><span className={strengthTone(plan.strength)}>{plan.strength}%</span><StrengthTicks pct={plan.strength} /></dd>
        </div>
        <div className="flex items-center justify-between py-3"><dt className="text-muted-foreground">Active for</dt><dd className="font-semibold">{plan.durationDays} days</dd></div>
      </dl>
      <div className="mt-3">
        <TextField label="Amount" value={`${plan.priceUsd}`} readOnly tabIndex={-1} endAdornment={<span className="text-sm font-semibold">USD</span>} className="pr-16" />
        <p className="mt-2 flex justify-between text-xs"><span>Current balance</span><span><HideableAmount>{formatUsd(balanceUsd)}</HideableAmount></span></p>
      </div>
      <div className="mt-4">
        <ActionForm
          action={purchaseSignalAction}
          submitLabel="Purchase"
          resetOnSuccess={false}
          disabled={blockedReason !== null || !affordable}
          testId={`purchase-${plan.id}`}
          confirm={{ message: `${formatUsd(plan.priceUsd)} will be taken from your active account.` }}
          toast={{ title: "Signal purchased" }}
          celebrate={{ title: "Signal purchased", description: `${plan.name} is active for ${plan.durationDays} days.` }}
        >
          <input type="hidden" name="planId" value={plan.id} />
        </ActionForm>
        {blockedReason ? (
          <Notice tone="warning" compact className="mt-3">{blockedReason}</Notice>
        ) : !affordable ? (
          <Notice tone="warning" compact className="mt-3">Not enough available USD. <Link href="/deposit" className="text-primary hover:underline">Deposit</Link></Notice>
        ) : null}
      </div>
    </section>
  );
}
