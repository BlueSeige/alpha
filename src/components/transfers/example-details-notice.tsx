import { EXAMPLE_DETAILS_NOTICE } from "@/lib/simulation-labels";

/** Shown under payment and payout details while Simulation mode is on. The parent decides; there is no way to hide it. */
export function ExampleDetailsNotice() {
  return (
    <p data-testid="example-details-notice" className="text-xs text-muted-foreground">
      {EXAMPLE_DETAILS_NOTICE}
    </p>
  );
}
