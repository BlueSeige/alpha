import "dotenv/config";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { testDatabaseUrl } from "./src/test/test-db-url";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.db.test.ts"],
    globalSetup: ["./src/test/db-global-setup.ts"],
    fileParallelism: false, // every file shares one database
    // SIMULATION_MODE is pinned off so a developer .env cannot flip the off-mode suites; tests that need it on use vi.stubEnv.
    env: { DATABASE_URL: testDatabaseUrl(), SIMULATION_MODE: "false" },
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
