"use client";

import { useState, type ReactNode } from "react";
import { ProjectCover } from "@/components/earn/art";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { CAPTIONS, CYCLE_LABEL, unitsLeft } from "@/lib/earn/labels";
import type { ProductRow } from "@/lib/earn/queries";
import { cn } from "@/lib/utils";

const usd = (value: string) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value));

/** The project's cover (uploaded by an administrator or drawn locally, never a remote photo) with a soft gradient and the location along the bottom. */
export function ProjectHero({ product, className, overlay = true }: { product: ProductRow; className?: string; overlay?: boolean }) {
  return (
    <div className={cn("relative w-full overflow-hidden", className)}>
      <ProjectCover id={product.id} name={product.name} artKey={product.art} imageId={product.imageId} />
      <div aria-hidden className="absolute inset-0 bg-linear-to-t from-black/65 via-black/10 to-transparent" />
      {overlay && product.location && <p className="absolute bottom-3 left-4 max-w-[70%] truncate text-xs font-medium text-white/90 drop-shadow">{product.location}</p>}
    </div>
  );
}

const TABS = [
  { id: "project", label: "This project" },
  { id: "documents", label: "Documents" },
] as const;

/** "View project": a drawer with the placeholder image, the overview and the tabs This project and Documents. */
export function ProjectSheet({ product, children }: { product: ProductRow; children?: ReactNode }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("project");
  const left = unitsLeft(product.totalUnits, product.unitsSold);
  const row = "flex items-center justify-between py-3 text-sm";
  return (
    <Sheet>
      <SheetTrigger asChild><Button variant="secondary" className="h-10 w-full" data-testid={`view-project-${product.id}`}>View project</Button></SheetTrigger>
      <SheetContent>
        <ProjectHero product={product} className="aspect-video shrink-0" />
        <SheetHeader className="pt-0">
          <SheetTitle>{product.name}</SheetTitle>
          <SheetDescription>{product.description || "A placeholder project."}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4">
          <nav aria-label="Project sections" className="flex gap-6 border-b border-border">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-current={t.id === tab ? "page" : undefined}
                className={cn("-mb-px border-b-2 pb-3 text-sm font-medium", t.id === tab ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
              >
                {t.label}
              </button>
            ))}
          </nav>
          {tab === "project" ? (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">Overview</h3>
              <dl className="divide-y divide-border">
                <div className={row}><dt className="text-muted-foreground">Location</dt><dd className="font-medium">{product.location ?? "-"}</dd></div>
                <div className={row}><dt className="text-muted-foreground">Strategy</dt><dd className="font-medium">{product.strategy ?? "-"}</dd></div>
                <div className={row}><dt className="text-muted-foreground">Term</dt><dd className="font-medium">{product.termDays ? `${product.termDays} days` : "-"}</dd></div>
                <div className={row}><dt className="text-muted-foreground">Cycle</dt><dd className="font-medium">{CYCLE_LABEL[product.cycle]}</dd></div>
                <div className={row}><dt className="text-muted-foreground">Price per share</dt><dd className="font-medium tabular-nums">{usd(product.minAmount)}</dd></div>
                <div className={row}><dt className="text-muted-foreground">Maximum</dt><dd className="font-medium tabular-nums">{product.maxAmount ? usd(product.maxAmount) : "No limit"}</dd></div>
                <div className={row}><dt className="text-muted-foreground">Shares left</dt><dd className="font-medium tabular-nums">{left === null ? "Not limited" : `${left} of ${product.totalUnits}`}</dd></div>
                <div className={row}><dt className="text-muted-foreground">ROI</dt><dd className="font-semibold text-emerald-400">{product.roiPct}%</dd></div>
              </dl>
              <p className="text-xs text-muted-foreground">{CAPTIONS.rates}</p>
            </div>
          ) : (
            <p className="rounded-xl border border-border bg-secondary/30 p-4 text-sm text-muted-foreground" data-testid="project-documents">No documents</p>
          )}
          {children}
        </div>
      </SheetContent>
    </Sheet>
  );
}
