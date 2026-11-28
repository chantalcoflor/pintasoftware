import { config } from "dotenv";
import { defineConfig, env } from "prisma/config";

// Same precedence as Next.js: .env.local overrides .env
config({ path: [".env.local", ".env"], quiet: true });

export default defineConfig({
  // Multi-file schema: one .prisma file per module in prisma/schema/
  schema: "prisma/schema",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
