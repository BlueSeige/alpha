import Link from "next/link";
import { AssetBadge, OpenPositionDialog } from "@/components/earn/pool-card";
import type { ProductRow } from "@/lib/earn/queries";

/** A mining pool: "<ASSET> POOL", name, ROI, limits and the Choose this pool button. */
export function MiningPoolCard({ product, isAdmin, disabled }: { product: ProductRow; isAdmin: boolean; disabled?: boolean }) {
  return (
    <article data-testid={`pool-${product.id}`} className="flex flex-col rounded-2xl border border-border bg-card p-5">
      <header className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <AssetBadge symbol={product.assetSymbol} className="size-6 text-[10px]" />
          {product.assetSymbol} POOL
        </p>
        {isAdmin && <Link href="/manage/earn?kind=MINING" className="text-sm font-medium text-primary hover:underline">Edit</Link>}
      </header>
      <h3 className="mt-4 text-lg font-semibold">{product.name}</h3>
      {product.description && <p className="mt-1 text-sm text-muted-foreground">{product.description}</p>}
      <div className="mt-5 space-y-1 text-sm">
        <p className="font-medium text-emerald-400">{product.roiPct}% ROI{product.termDays ? ` in ${product.termDays} days` : ""}</p>
        <p className="font-semibold tabular-nums">{product.minAmount} {product.assetSymbol} <span className="font-normal text-muted-foreground">(MINIMUM)</span></p>
        <p className="font-semibold tabular-nums">{product.maxAmount ? `${product.maxAmount} ${product.assetSymbol}` : "No limit"} <span className="font-normal text-muted-foreground">(MAXIMUM)</span></p>
        {product.hashrateGhsPerUnit && <p className="text-muted-foreground">{product.hashrateGhsPerUnit} GH/s per {product.assetSymbol}</p>}
      </div>
      <div className="mt-auto pt-5"><OpenPositionDialog product={product} trigger="Choose this pool" noun="mining contract" disabled={disabled} /></div>
    </article>
  );
}
