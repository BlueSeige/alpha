import { simulationNotice } from "@/lib/simulation";
import { cn } from "@/lib/utils";

/** One muted line, on every page, while Simulation mode is on. Renders nothing when it is off. It cannot be hidden. */
export function SimulationNotice({ className }: { className?: string }) {
  const text = simulationNotice();
  if (!text) return null;
  return (
    <p role="note" data-testid="simulation-notice" className={cn("text-xs text-muted-foreground", className)}>
      {text}
    </p>
  );
}
