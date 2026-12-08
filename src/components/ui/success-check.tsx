import { cn } from "@/lib/utils";

/** An animated tick: the ring pops in and the check is drawn with a stroke (about 400ms). Static under reduced motion. */
export function SuccessCheck({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 52 52" aria-hidden className={cn("size-14", className)} fill="none">
      <circle className="success-ring" cx="26" cy="26" r="23" stroke="currentColor" strokeOpacity="0.35" strokeWidth="3" />
      <circle className="success-ring" cx="26" cy="26" r="23" fill="currentColor" fillOpacity="0.12" />
      <path className="success-check" d="M15 27l8 8 14-17" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

type PanelProps = { title: string; description?: string; className?: string; children?: React.ReactNode };

/** The big confirmation moment: animated check, a title and a line of detail. */
export function SuccessPanel({ title, description, className, children }: PanelProps) {
  return (
    <div role="status" data-testid="success-panel" className={cn("flex flex-col items-center gap-2 py-6 text-center", className)}>
      <SuccessCheck className="text-emerald-400" />
      <p className="success-text text-lg font-semibold">{title}</p>
      {description && <p className="success-text max-w-xs text-sm text-muted-foreground">{description}</p>}
      {children && <div className="success-text mt-2 w-full">{children}</div>}
    </div>
  );
}
