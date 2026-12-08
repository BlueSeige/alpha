import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";
import { LogoMark } from "./logo-mark";

/**
 * One size scale for the logo everywhere. `sm` is the compact header mark (app sidebar, mobile menu, homepage nav, admin shells),
 * `md` the footer, `lg` the auth pages and the full-page 404.
 */
const SIZES = {
  sm: { gap: "gap-2", mark: "size-[26px]", top: "text-[16px] tracking-[0.08em]", bottom: "mt-1 text-[7px] tracking-[0.4em]" },
  md: { gap: "gap-2.5", mark: "size-[30px]", top: "text-[18px] tracking-[0.08em]", bottom: "mt-1 text-[8px] tracking-[0.42em]" },
  lg: { gap: "gap-3", mark: "size-9", top: "text-[20px] tracking-[0.09em]", bottom: "mt-1.5 text-[9px] tracking-[0.42em]" },
} as const;

export type LogoSize = keyof typeof SIZES;
type LogoProps = { size?: LogoSize; className?: string; showWordmark?: boolean };

export function Logo({ size = "sm", className, showWordmark = true }: LogoProps) {
  const s = SIZES[size];
  return (
    <span className={cn("inline-flex items-center", s.gap, className)}>
      <LogoMark className={cn("shrink-0", s.mark)} />
      {showWordmark && (
        <span className="leading-none">
          <span className={cn("block font-bold text-foreground", s.top)}>{brand.wordmark.top}</span>
          <span className={cn("block pl-0.5 font-semibold text-primary", s.bottom)}>{brand.wordmark.bottom}</span>
        </span>
      )}
    </span>
  );
}
