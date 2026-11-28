import { execSync } from "node:child_process";

/** Removes test data and restores the forced password change on the dev logins. */
export default function globalTeardown() {
  execSync("npx tsx tests/e2e/restore-accounts.ts", { stdio: "inherit" });
}
