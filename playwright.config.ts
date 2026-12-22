import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  // The simulation suite needs a server with SIMULATION_MODE=true: pnpm e2e:sim.
  testIgnore: /simulation.spec.ts$/,
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  // The dev server compiles on demand and renders slowly on a loaded machine, so waiting is cheap and flaking is not.
  expect: { timeout: 30_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      // Use the Edge that ships with Windows so no browser download is needed.
      // On other systems run `pnpm exec playwright install chromium` once.
      use: { ...devices["Desktop Chrome"], channel: process.platform === "win32" ? "msedge" : undefined },
    },
  ],
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000/login",
    reuseExistingServer: true,
    timeout: 180_000,
    // Deterministic prices: no e2e test touches the network. A server you started yourself must have PRICE_FEED=stub too.
    // The chat provider is cleared so the suite exercises the built-in support chat; the third-party widget needs the network.
    env: { PRICE_FEED: "stub", SIMULATION_MODE: "false", NEXT_PUBLIC_CHAT_PROVIDER: "", NEXT_PUBLIC_CHAT_ID: "" },
  },
});
