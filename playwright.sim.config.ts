import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Simulation-mode suite: pnpm e2e:sim. It starts its own dev server with SIMULATION_MODE=true and the stub feed, so stop any
// other `pnpm dev` first (two next dev servers cannot run together, and a running one would have the switch off).
export default defineConfig({
  ...base,
  testIgnore: undefined,
  testMatch: /simulation\.spec\.ts$/,
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000/login",
    reuseExistingServer: false,
    timeout: 180_000,
    env: { PRICE_FEED: "stub", SIMULATION_MODE: "true" },
  },
});
