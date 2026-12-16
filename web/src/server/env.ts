import "server-only";
import {
  appEnvSchema,
  dbEnvSchema,
  describeEnvError,
  type AppEnv,
  type DbEnv,
} from "./env.schema";

/**
 * Typed server environment (B0.3). The schemas live in `env.schema.ts`; this file adds the
 * `server-only` guard and caching.
 *
 * Secrets live only in the hosting provider's environment settings — never in git.
 * `.env.example` lists every variable with a safe placeholder; copy it to `.env.local` for
 * local development. docs/ENVIRONMENTS.md says which value belongs where.
 *
 * Parsing is **lazy and cached**: a schema runs the first time its accessor is called, not
 * when this module is imported. It is also **split by concern**, because a `next build` that
 * renders only public pages must not fail for want of a database URL — while any code path
 * that does need the database fails immediately, naming the variable.
 *
 * Client code must never import this file (src/server/README.md). Values the browser needs
 * go through `src/lib/publicEnv.ts` and a `NEXT_PUBLIC_` variable.
 */

export type { AppEnv, DbEnv };

let appCache: AppEnv | null = null;
let dbCache: DbEnv | null = null;

/** App and site settings. Safe to call anywhere on the server; never needs a database. */
export function serverEnv(): AppEnv {
  if (appCache) return appCache;
  const parsed = appEnvSchema.safeParse(process.env);
  if (!parsed.success) throw new Error(describeEnvError("server", parsed.error));
  appCache = parsed.data;
  return appCache;
}

/** Database settings. Only `src/server/db` should need this. Throws if DATABASE_URL is absent. */
export function dbEnv(): DbEnv {
  if (dbCache) return dbCache;
  const parsed = dbEnvSchema.safeParse(process.env);
  if (!parsed.success) throw new Error(describeEnvError("database", parsed.error));
  dbCache = parsed.data;
  return dbCache;
}
