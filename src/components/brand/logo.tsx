import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";
import { LogoMark } from "./logo-mark";

type LogoProps = { className?: string; markClassName?: string; showWordmark?: boolean };

export function Logo({ className, markClassName, showWordmark = true }: LogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <LogoMark className={cn("size-10 shrink-0", markClassName)} />
      {showWordmark && (
        <span className="leading-none">
          <span className="block text-[22px] font-bold tracking-[0.09em] text-foreground">
            {brand.wordmark.top}
          </span>
          <span className="mt-1.5 block pl-0.5 text-[9.5px] font-semibold tracking-[0.42em] text-primary">
            {brand.wordmark.bottom}
          </span>
        </span>
      )}
    </span>
  );
}
