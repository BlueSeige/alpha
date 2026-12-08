import { Skeleton } from "@/components/ui/skeleton";

type Variant = "dashboard" | "table" | "cards" | "trade" | "form";

function TableBlock({ rows = 7 }: { rows?: number }) {
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
      <Skeleton className="h-5 w-40" />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-11 w-full" />
      ))}
    </div>
  );
}

/** What a page shows while its data loads, shaped like the page so nothing jumps when it arrives. */
export function PageSkeleton({ variant = "table" }: { variant?: Variant }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" data-testid="page-skeleton" className="space-y-6">
      <span className="sr-only">Loading…</span>
      {variant === "dashboard" && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-72" />
            <Skeleton className="h-72" />
          </div>
        </>
      )}
      {variant === "table" && (
        <>
          <div className="flex gap-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-10 w-32" /></div>
          <TableBlock />
        </>
      )}
      {variant === "cards" && (
        <>
          <Skeleton className="h-10 w-72" />
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-52 rounded-2xl" />)}
          </div>
        </>
      )}
      {variant === "trade" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
          <Skeleton className="h-[28rem] rounded-2xl" />
          <Skeleton className="h-[28rem] rounded-2xl" />
        </div>
      )}
      {variant === "form" && (
        <div className="mx-auto max-w-xl space-y-4 rounded-2xl border border-border bg-card p-6">
          <Skeleton className="h-6 w-48" />
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-11 w-full" />)}
          <Skeleton className="h-11 w-full" />
        </div>
      )}
    </div>
  );
}
