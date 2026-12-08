"use client";

import { Check, Info } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ExpertAvatar } from "@/components/earn/art";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { CAPTIONS, compactCount } from "@/lib/earn/labels";
import type { ProductRow } from "@/lib/earn/queries";
import { cn } from "@/lib/utils";

export type ExpertResult = { id: string; percent: string; reason: string; createdAt: string };

const usd = (value: string) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(value));

/** The expert's illustrated portrait with the "listed by the platform" tick. Uploaded by an administrator, or drawn locally; never a remote photo. */
export function ExpertPortrait({ product, className = "size-16" }: { product: ProductRow; className?: string }) {
  return (
    <span className="relative shrink-0">
      <ExpertAvatar id={product.id} name={product.name} artKey={product.art} imageId={product.imageId} className={className} />
      <span title="Listed by the platform" className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-card">
        <Check className="size-3" strokeWidth={3} aria-hidden />
        <span className="sr-only">Listed by the platform</span>
      </span>
    </span>
  );
}

const TABS = [
  { id: "stats", label: "Stats" },
  { id: "trades", label: "Trades" },
] as const;

/** "View": a drawer with the expert, the minimum-amount notice and the tabs Stats and Trades (the results entered for the expert). */
export function ExpertSheet({ product, results, children }: { product: ProductRow; results: ExpertResult[]; children?: ReactNode }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("stats");
  const profile = product.profile;
  const stats = profile
    ? [
        { label: "Win rate", value: `${profile.winRatePct}%`, tone: "text-emerald-400" },
        { label: "Profit share", value: `${profile.profitSharePct}%`, tone: "text-primary" },
        { label: "Wins", value: String(profile.wins), tone: "" },
        { label: "Losses", value: String(profile.losses), tone: "" },
        { label: "Trades", value: String(profile.trades), tone: "" },
        { label: "Min. startup", value: usd(product.minAmount), tone: "" },
      ]
    : [];
  return (
    <Sheet>
      <SheetTrigger asChild><Button variant="secondary" className="h-11 w-full" data-testid={`view-expert-${product.id}`}>View</Button></SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle className="flex items-center gap-3">
            <ExpertPortrait product={product} />
            <span>
              <span className="block">{product.name}</span>
              <span className="block text-sm font-normal text-muted-foreground">{profile?.handle} · {compactCount(profile?.followers ?? 0)} Followers</span>
            </span>
          </SheetTitle>
          <SheetDescription>{CAPTIONS.statistics}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4">
          {children}
          <p className="flex items-start gap-2 text-sm"><Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />The minimum amount required to copy this expert is {usd(product.minAmount)}.</p>
          <nav aria-label="Expert sections" className="flex gap-6 border-b border-border">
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
          {tab === "stats" ? (
            <dl className="grid grid-cols-2 gap-3" data-testid="expert-stats">
              {stats.map((stat) => (
                <div key={stat.label} className="rounded-xl bg-secondary/40 p-4">
                  <dt className="text-sm text-muted-foreground">{stat.label}</dt>
                  <dd className={cn("mt-1 font-semibold tabular-nums", stat.tone)}>{stat.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <ul className="space-y-2" data-testid="expert-trades">
              {results.map((result) => {
                const negative = result.percent.startsWith("-");
                return (
                  <li key={result.id} className="flex items-center justify-between gap-3 rounded-xl bg-secondary/40 px-4 py-3 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate">{result.reason}</span>
                      <span className="block text-xs text-muted-foreground">{result.createdAt.slice(0, 10)}</span>
                    </span>
                    <span className={cn("font-semibold tabular-nums", negative ? "text-destructive" : "text-emerald-400")}>{negative ? "" : "+"}{result.percent}%</span>
                  </li>
                );
              })}
              {results.length === 0 && <li className="rounded-xl bg-secondary/40 p-4 text-sm text-muted-foreground">No trades have been entered for this expert yet.</li>}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">{CAPTIONS.statistics}</p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
