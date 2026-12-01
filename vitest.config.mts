import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    alias: {
      // `server-only` throws outside a React Server environment; stub it for unit tests.
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    // First imports of heavy modules (argon2, mailparser, Prisma types) can be slow on a busy machine
    testTimeout: 30_000,
    hookTimeout: 30_000,
    include: [
      "src/**/*.test.ts",
      "src/**/*.test.tsx",
      "tests/unit/**/*.test.ts",
      "tests/payroll/**/*.test.ts",
    ],
    exclude: ["tests/e2e/**", "node_modules/**"],
    coverage: {
      provider: "v8",
      // Stage 14 target: 90% on the payroll engine and src/lib (`npm run test:coverage`)
      include: ["src/modules/payroll/engine/**", "src/lib/**"],
      exclude: ["**/*.test.ts"],
      thresholds: { lines: 90, statements: 90 },
    },
  },
});
