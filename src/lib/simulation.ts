import { ValidationError } from "@/lib/ledger/errors";
import { SIMULATION_NOTICE, SIMULATION_ONLY } from "@/lib/simulation-labels";

/**
 * Simulation mode: a deploy-time switch, read here and nowhere else. On only when SIMULATION_MODE is exactly "true" once trimmed
 * and lower-cased; every other value (unset, "1", "yes", "tru", ...) is off. It is read on every call, never cached, never taken
 * from a request, a cookie or the database.
 */
export function isSimulation(env: Record<string, string | undefined> = process.env): boolean {
  return (env.SIMULATION_MODE ?? "").trim().toLowerCase() === "true";
}

/** Throws the standard refusal when Simulation mode is off. */
export function assertSimulation(): void {
  if (!isSimulation()) throw new ValidationError(SIMULATION_ONLY);
}

/** The footer line shown on every page while the mode is on, otherwise null. */
export function simulationNotice(env: Record<string, string | undefined> = process.env): string | null {
  return isSimulation(env) ? SIMULATION_NOTICE : null;
}
