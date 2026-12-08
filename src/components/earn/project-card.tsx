import Link from "next/link";
import { openPositionAction } from "@/actions/earn";
import { TextField } from "@/components/auth/text-field";
import { ActionDialog } from "@/components/manage/action-dialog";
import { ProjectHero, ProjectSheet } from "@/components/earn/project-sheet";
import { CAPTIONS, unitsLeft } from "@/lib/earn/labels";
import type { ProductRow } from "@/lib/earn/queries";

const usd = (value: string) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value));

/** A real-estate project: cover illustration, title, description, minimum (one share), ROI, strategy, View project and Invest now. */
export function ProjectCard({ product, isAdmin, disabled, closed }: { product: ProductRow; isAdmin: boolean; disabled?: boolean; closed?: boolean }) {
  const left = unitsLeft(product.totalUnits, product.unitsSold);
  const soldOut = left === 0;
  const stat = "flex flex-col gap-1 text-sm";
  return (
    <article data-testid={`project-${product.id}`} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4">
      <div className="relative">
        <ProjectHero product={product} className="aspect-video rounded-xl" />
        {isAdmin && (
          <Link href="/manage/earn?kind=REAL_ESTATE" className="absolute top-3 right-3 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/80">Edit</Link>
        )}
        {(closed || soldOut) && (
          <span className="absolute top-3 left-3 rounded-full bg-background/80 px-3 py-1 text-xs font-medium">{soldOut ? "Sold out" : "Closed"}</span>
        )}
      </div>
      <div>
        <h3 className="font-semibold">{product.name}</h3>
        <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{product.description}</p>
      </div>
      <dl className="mt-auto grid grid-cols-3 gap-3">
        <div className={stat}><dt className="text-muted-foreground">Minimum</dt><dd className="font-semibold tabular-nums">{usd(product.minAmount)}</dd></div>
        <div className={stat}><dt className="text-muted-foreground">ROI</dt><dd className="font-semibold text-emerald-400">{product.roiPct}%</dd></div>
        <div className={`${stat} text-right`}><dt className="text-muted-foreground">Strategy</dt><dd className="font-semibold">{product.strategy ?? "-"}</dd></div>
      </dl>
      <div className="grid grid-cols-2 gap-3">
        <ProjectSheet product={product} />
        {closed || soldOut ? (
          <button type="button" disabled className="h-10 rounded-lg bg-secondary px-4 text-sm font-medium text-muted-foreground">Not open</button>
        ) : (
          <ActionDialog
            trigger="Invest now"
            triggerVariant="default"
            title={product.name}
            description={`One share costs ${usd(product.minAmount)}${product.maxAmount ? `, up to ${usd(product.maxAmount)} in total` : ""}. A fixed ${product.roiPct}% return is paid with your amount after ${product.termDays} days. You cannot take it out before then. ${CAPTIONS.rates}`}
            action={openPositionAction}
            submitLabel="Invest"
            disabled={disabled}
            confirm={{ message: "{units} shares will be taken from your available balance and locked until the term ends." }}
          >
            <input type="hidden" name="productId" value={product.id} />
            <TextField label={left === null ? "Shares" : `Shares (${left} left)`} name="units" inputMode="numeric" autoComplete="off" placeholder="1" required />
          </ActionDialog>
        )}
      </div>
    </article>
  );
}
