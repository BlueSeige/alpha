import "dotenv/config";
import { execSync } from "node:child_process";

// Makes sure the admin from ADMIN_EMAIL / ADMIN_PASSWORD exists. Requires `pnpm db:up` to have been run.
export default function globalSetup() {
  execSync("pnpm db:seed", { stdio: "inherit" });
}
