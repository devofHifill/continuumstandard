import { z } from "zod";

/**
 * The environment schemas, with no runtime of their own (B0.3).
 *
 * Kept apart from `env.ts` so tooling that runs **outside** the Next.js server — the
 * `check:env` script, and later drizzle-kit and the seed script — can validate the same
 * rules. `env.ts` holds the `server-only` guard and the cached accessors; it is the only
 * thing application code should import.
 */

export const appEnvSchema = z.object({
  /**
   * Which deployment this is. Separate from NODE_ENV, which is only ever "development",
   * "production" or "test" and says nothing about *which* built environment is running —
   * preview, staging and production are all NODE_ENV=production.
   */
  APP_ENV: z.enum(["local", "preview", "staging", "production"]).default("local"),

  /** Public origin, no trailing slash. Used for canonical URLs, sitemap.xml and robots.txt. */
  SITE_BASE_URL: z
    .url("must be a full URL, e.g. https://www.example.com")
    .refine((v) => !v.endsWith("/"), { message: "must not end with a slash" })
    // TODO (B9.5 / client): replace once apex vs www is chosen for thecontinuumstandard.com.
    .default("https://www.continuum-standard.com"),

  /**
   * Which backend the app's own screens talk to.
   *
   * `mock` — the browser's localStorage, as every screen has done since F0. The client
   * preview runs this way, and will until B7 switches the frontend over.
   * `api`  — the real server. Only then may the proxy turn signed-out visitors away, because
   * only then does a session live in a cookie the server can see (B2.7, B7.1).
   *
   * Without this flag, adding server-side route protection would immediately bounce every
   * visitor of the mock build — including the client, mid-review.
   */
  AUTH_MODE: z.enum(["mock", "api"]).default("mock"),

  /** Search engines are shut out everywhere until production turns this on (B9.5). */
  SITE_ALLOW_INDEXING: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

const postgresUrl = (what: string) =>
  z
    .string()
    .min(1)
    .refine((v) => v.startsWith("postgres://") || v.startsWith("postgresql://"), {
      message: `${what} must be a postgres:// or postgresql:// connection string`,
    });

export const dbEnvSchema = z.object({
  /**
   * How the **running application** connects: as a non-superuser role that row-level
   * security actually applies to (BD5). Local dev points at the Docker container
   * (docs/LOCAL_DEV.md).
   */
  DATABASE_URL: postgresUrl("DATABASE_URL"),
});

/**
 * How **migrations and the seed script** connect: as the schema owner, which may create and
 * alter tables. Deliberately separate from DATABASE_URL — an owner connection bypasses
 * row-level security, so the application must never hold one (B1.3).
 *
 * Only drizzle-kit and `npm run db:seed` read this; the app never does.
 */
export const migrationEnvSchema = z.object({
  MIGRATION_DATABASE_URL: postgresUrl("MIGRATION_DATABASE_URL"),
});

export type MigrationEnv = z.infer<typeof migrationEnvSchema>;

export type AppEnv = z.infer<typeof appEnvSchema>;
export type DbEnv = z.infer<typeof dbEnvSchema>;

/** Turn a Zod failure into a message that names each variable and what is wrong with it. */
export function describeEnvError(what: string, error: z.ZodError): string {
  const problems = error.issues
    .map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
  return (
    `Invalid ${what} environment (APP_ENV=${process.env.APP_ENV ?? "local"}):\n${problems}\n` +
    "Copy .env.example to .env.local and fill in the blanks — see docs/ENVIRONMENTS.md."
  );
}
