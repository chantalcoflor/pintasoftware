import { execSync } from "node:child_process";

/** Resets the development accounts before the suite (runs the script with tsx). */
export default function globalSetup() {
  execSync("npx tsx tests/e2e/reset-accounts.ts", { stdio: "inherit" });
}
