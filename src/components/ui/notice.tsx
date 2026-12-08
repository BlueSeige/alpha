import { AlertTriangle, CheckCircle2, Info, XCircle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type Tone = "info" | "success" | "warning" | "danger";

const TONES: Record<Tone, { box: string; icon: string; Icon: LucideIcon }> = {
  info: { box: "border-sky-500/30 bg-sky-500/10", icon: "text-sky-400", Icon: Info },
  success: { box: "border-emerald-500/30 bg-emerald-500/10", icon: "text-emerald-400", Icon: CheckCircle2 },
  warning: { box: "border-amber-500/30 bg-amber-500/10", icon: "text-amber-400", Icon: AlertTriangle },
  danger: { box: "border-red-500/40 bg-red-500/10", icon: "text-red-400", Icon: XCircle },
};

type Props = React.ComponentProps<"div"> & { tone?: Tone; compact?: boolean };

/** A status note with an icon and a tinted box, for messages that stay on the page (blocked reasons, review states, demo notices). */
export function Notice({ tone = "info", compact = false, className, children, ...props }: Props) {
  const { box, icon, Icon } = TONES[tone];
  return (
    <div role="status" data-testid="notice" className={cn("flex items-start gap-2.5 rounded-xl border text-sm", compact ? "p-2.5 text-xs" : "p-3.5", box, className)} {...props}>
      <Icon aria-hidden className={cn("mt-0.5 shrink-0", compact ? "size-3.5" : "size-4", icon)} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
