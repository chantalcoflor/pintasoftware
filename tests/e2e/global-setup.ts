import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";

/** Resets the development accounts before the suite (runs the script with tsx). */
export default function globalSetup() {
  writeFileSync("tests/e2e/.run-start", new Date().toISOString());
  execSync("npx tsx tests/e2e/reset-accounts.ts", { stdio: "inherit" });
}
