import Link from "next/link";
import { openPositionAction } from "@/actions/earn";
import { TextField } from "@/components/auth/text-field";
import { ActionDialog } from "@/components/manage/action-dialog";
import { CAPTIONS, CYCLE_LABEL } from "@/lib/earn/labels";
import type { ProductRow } from "@/lib/earn/queries";

/** A round badge with the asset's first letters: no remote icons. */
export function AssetBadge({ symbol, className = "size-10" }: { symbol: string; className?: string }) {
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary ${className}`}>
      {symbol.slice(0, 2)}
    </span>
  );
}

const termText = (days: number | null) => (days ? `${days} day${days === 1 ? "" : "s"}` : "-");

/** The amount dialog shared by the stake and mining cards. */
export function OpenPositionDialog({ product, trigger, disabled, noun }: { product: ProductRow; trigger: string; disabled?: boolean; noun: string }) {
  return (
    <ActionDialog
      trigger={trigger}
      triggerVariant="default"
      title={product.name}
      description={`${product.minAmount} to ${product.maxAmount ?? "any amount"} ${product.assetSymbol}. A fixed ${product.roiPct}% return is paid with your amount after ${termText(product.termDays)}. You cannot take it out before then. ${CAPTIONS.rates}`}
      action={openPositionAction}
      submitLabel={`Open ${noun}`}
      disabled={disabled}
      toast={{ title: `${noun} opened` }}
      celebrate={{ title: `${noun} opened`, description: (data) => `${data.get("amount")} ${product.assetSymbol} in ${product.name}.` }}
    >
      <input type="hidden" name="productId" value={product.id} />
      <TextField label="Amount" name="amount" inputMode="decimal" autoComplete="off" placeholder={product.minAmount} endAdornment={<span className="text-sm font-semibold">{product.assetSymbol}</span>} className="pr-20" required />
    </ActionDialog>
  );
}

/** A stake pool: asset, limits, cycle, ROI and term, and the Stake button. */
export function PoolCard({ product, isAdmin, disabled }: { product: ProductRow; isAdmin: boolean; disabled?: boolean }) {
  const row = "flex items-center justify-between border-t border-border py-3 first:border-t-0";
  return (
    <article data-testid={`pool-${product.id}`} className="flex flex-col rounded-2xl border border-border bg-card p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <AssetBadge symbol={product.assetSymbol} />
          <div>
            <h3 className="font-semibold leading-tight">{product.name}</h3>
            <p className="text-sm text-muted-foreground">{product.assetName} · {product.assetSymbol}</p>
          </div>
        </div>
        {isAdmin && <Link href="/manage/earn?kind=STAKE" className="text-sm font-medium text-primary hover:underline">Edit</Link>}
      </header>
      <dl className="mt-5 text-sm">
        <div className={row}><dt className="text-muted-foreground">Minimum</dt><dd className="font-semibold tabular-nums">{product.minAmount} {product.assetSymbol}</dd></div>
        <div className={row}><dt className="text-muted-foreground">Maximum</dt><dd className="font-semibold tabular-nums">{product.maxAmount ? `${product.maxAmount} ${product.assetSymbol}` : "No limit"}</dd></div>
        <div className={row}><dt className="text-muted-foreground">Cycle</dt><dd className="font-semibold">{CYCLE_LABEL[product.cycle]}</dd></div>
        <div className={row}><dt className="text-muted-foreground">Return</dt><dd className="font-semibold text-emerald-400">{product.roiPct}% after {termText(product.termDays)}</dd></div>
      </dl>
      <div className="mt-auto pt-5"><OpenPositionDialog product={product} trigger="Stake" noun="stake" disabled={disabled} /></div>
    </article>
  );
}
