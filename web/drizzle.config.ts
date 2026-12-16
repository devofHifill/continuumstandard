import { fileURLToPath } from "node:url";
import { loadEnvConfig } from "@next/env";
import { defineConfig } from "drizzle-kit";
import { migrationEnvSchema } from "./src/server/env.schema";

/**
 * drizzle-kit configuration (B1.4).
 *
 * Runs outside the Next.js server, so it loads `.env*` through @next/env — the same files,
 * the same precedence, no second copy of the values.
 *
 * It connects with MIGRATION_DATABASE_URL (the schema owner), never DATABASE_URL: creating
 * and altering tables is the owner's job, and the application's role must not be able to.
 */
loadEnvConfig(fileURLToPath(new URL(".", import.meta.url)), true, {
  info: () => {},
  error: console.error,
});

const parsed = migrationEnvSchema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(
    "drizzle-kit needs MIGRATION_DATABASE_URL (the schema owner's connection). " +
      "Copy .env.example to .env.local — see docs/LOCAL_DEV.md.",
  );
}

export default defineConfig({
  schema: "./src/server/db/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
  casing: "snake_case",
  dbCredentials: { url: parsed.data.MIGRATION_DATABASE_URL },
  // Keep generated SQL reviewable: one statement per line, no reordering surprises.
  verbose: true,
  strict: true,
});
