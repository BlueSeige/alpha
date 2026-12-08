import Link from "next/link";
import { openPositionAction, stopCopyAction } from "@/actions/earn";
import { TextField } from "@/components/auth/text-field";
import { ExpertAvatar, ExpertSheet, type ExpertResult } from "@/components/earn/expert-sheet";
import { ActionDialog } from "@/components/manage/action-dialog";
import { CAPTIONS, compactCount } from "@/lib/earn/labels";
import type { ProductRow } from "@/lib/earn/queries";

const usd = (value: string) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(value));

/** What stopping a running copy would pay right now (worked out by the server). */
export type CopyingNow = { positionId: string; payout: string; result: string };

/** Copy, or Cancel while copying. `blocked` is why a Copy would be refused (shown in the dialog; the server refuses it too). */
export function CopyControl({ product, copying, blocked }: { product: ProductRow; copying?: CopyingNow; blocked?: string | null }) {
  if (copying) {
    const result = Number(copying.result);
    return (
      <ActionDialog
        trigger="Cancel"
        triggerVariant="destructive"
        variant="destructive"
        title={`Stop copying ${product.name}`}
        description={`Copying stops now. Your amount and the results so far (${result >= 0 ? "+" : ""}${copying.result} USD), minus the expert's profit share on any profit, are paid back: about ${usd(copying.payout)}. ${CAPTIONS.statistics}`}
        action={stopCopyAction}
        submitLabel="Stop copying"
        resetOnSuccess={false}
      >
        <input type="hidden" name="positionId" value={copying.positionId} />
      </ActionDialog>
    );
  }
  return (
    <ActionDialog
      trigger="Copy"
      triggerVariant="default"
      title={`Copy ${product.name}`}
      description={`The minimum is ${usd(product.minAmount)}. The amount stays locked while you copy, and the expert keeps ${product.profile?.profitSharePct ?? 0}% of any profit when you stop. ${blocked ?? ""} ${CAPTIONS.statistics}`.replace(/\s+/g, " ").trim()}
      action={openPositionAction}
      submitLabel="Start copying"
      disabled={Boolean(blocked)}
    >
      <input type="hidden" name="productId" value={product.id} />
      <TextField label="Amount" name="amount" inputMode="decimal" autoComplete="off" placeholder={product.minAmount} endAdornment={<span className="text-sm font-semibold">USD</span>} className="pr-16" required />
    </ActionDialog>
  );
}

/** An expert: initial avatar, handle, followers, the stats the platform entered, View and Copy (or Cancel). */
export function ExpertCard({ product, results, isAdmin, copying, blocked }: { product: ProductRow; results: ExpertResult[]; isAdmin: boolean; copying?: CopyingNow; blocked?: string | null }) {
  const profile = product.profile;
  const cell = "flex flex-col gap-1 text-sm";
  const label = "text-muted-foreground";
  return (
    <article data-testid={`expert-${product.id}`} className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <ExpertAvatar name={product.name} className="size-14" />
          <div>
            <h3 className="font-semibold leading-tight">{product.name}</h3>
            <p className="text-sm text-muted-foreground">{profile?.handle}</p>
            <p className="text-sm"><span className="font-semibold">{compactCount(profile?.followers ?? 0)}</span> <span className="text-muted-foreground">Followers</span></p>
          </div>
        </div>
        {isAdmin && <Link href="/manage/earn?kind=COPY" className="text-sm font-medium text-primary hover:underline">Edit</Link>}
      </header>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-4">
        <div className={cell}><dt className={label}>Win rate</dt><dd className="font-semibold text-emerald-400">{profile?.winRatePct ?? 0}%</dd></div>
        <div className={cell}><dt className={label}>Profit share</dt><dd className="font-semibold text-primary">{profile?.profitSharePct ?? 0}%</dd></div>
        <div className={`${cell} text-right`}><dt className={label}>Wins</dt><dd className="font-semibold tabular-nums">{profile?.wins ?? 0}</dd></div>
        <div className={cell}><dt className={label}>Losses</dt><dd className="font-semibold tabular-nums">{profile?.losses ?? 0}</dd></div>
        <div className={cell}><dt className={label}>Trades</dt><dd className="font-semibold tabular-nums">{profile?.trades ?? 0}</dd></div>
        <div className={`${cell} text-right`}><dt className={label}>Min. startup</dt><dd className="font-semibold tabular-nums">{usd(product.minAmount)}</dd></div>
      </dl>
      <p className="text-xs text-muted-foreground">{CAPTIONS.statistics}</p>
      <div className="mt-auto grid grid-cols-2 gap-3">
        <ExpertSheet product={product} results={results}><CopyControl product={product} copying={copying} blocked={blocked} /></ExpertSheet>
        <CopyControl product={product} copying={copying} blocked={blocked} />
      </div>
    </article>
  );
}
