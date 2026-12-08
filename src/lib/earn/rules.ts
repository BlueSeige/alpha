import type { AccountMode } from "@/lib/mode";
import { ValidationError } from "@/lib/ledger/errors";
import { PLATFORM_PRODUCT_DEMO_ONLY } from "@/lib/earn/labels";
import { isSimulation } from "@/lib/simulation";

/**
 * Products whose return or strength is set by the platform (Signals now; Stake, Mining, Real Estate and Copy later) run on a
 * DEMO account always, and on a REAL account only while Simulation mode is on. This is the one function to change that rule.
 */
export function assertPlatformProductAllowed(mode: AccountMode): void {
  if (mode === "REAL" && !isSimulation()) throw new ValidationError(PLATFORM_PRODUCT_DEMO_ONLY);
}

export const platformProductAllowed = (mode: AccountMode): boolean => mode !== "REAL" || isSimulation();
