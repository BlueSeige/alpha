import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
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
    env: { SIMULATION_MODE: "false" },
  },
});
