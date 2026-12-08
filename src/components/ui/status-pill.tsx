import { ArrowDownRight, ArrowUpRight, Ban, CheckCircle2, CircleDot, Clock, Flag, ShieldCheck, Snowflake, XCircle, type LucideIcon } from "lucide-react";
import { statusStyle, TONE_CLASS, type StatusIcon } from "@/lib/status";
import { cn } from "@/lib/utils";

const ICONS: Record<StatusIcon, LucideIcon> = {
  check: CheckCircle2,
  clock: Clock,
  x: XCircle,
  dot: CircleDot,
  flag: Flag,
  snowflake: Snowflake,
  ban: Ban,
  shield: ShieldCheck,
};

type Props = {
  /** The raw status word, for example PENDING or APPROVED. */
  status: string;
  /** Overrides the default label (for example "Copying" for an active position). */
  label?: string;
  className?: string;
  "data-testid"?: string;
};

/** The one place a status becomes a coloured pill with an icon. Never print a status as plain words. */
export function StatusPill({ status, label, className, "data-testid": testId }: Props) {
  const style = statusStyle(status);
  const Icon = ICONS[style.icon];
  return (
    <span
      data-testid={testId}
      data-status={status}
      className={cn("inline-flex w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium", TONE_CLASS[style.tone], className)}
    >
      <Icon aria-hidden className="size-3" />
      {label ?? style.label}
    </span>
  );
}

/** Buy or Sell as a small coloured pill with an arrow. */
export function DirectionPill({ direction, label, className }: { direction: "BUY" | "SELL"; label?: string; className?: string }) {
  const buy = direction === "BUY";
  const Icon = buy ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      data-direction={direction}
      className={cn("inline-flex w-fit shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium", buy ? TONE_CLASS.success : TONE_CLASS.danger, className)}
    >
      <Icon aria-hidden className="size-3" />
      {label ?? (buy ? "Buy" : "Sell")}
    </span>
  );
}
