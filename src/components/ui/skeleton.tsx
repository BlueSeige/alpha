import { cn } from "@/lib/utils";

/** A pulsing placeholder block. The pulse stops for people who ask for reduced motion. */
export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div aria-hidden className={cn("animate-pulse rounded-lg bg-secondary motion-reduce:animate-none", className)} {...props} />;
}
