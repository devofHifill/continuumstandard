import "server-only";
import {
  appEnvSchema,
  dbEnvSchema,
  describeEnvError,
  mailEnvSchema,
  mediaEnvSchema,
  securityEnvSchema,
  type AppEnv,
  type DbEnv,
  type MailEnv,
  type MediaEnv,
  type SecurityEnv,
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

export type { AppEnv, DbEnv, MailEnv, MediaEnv, SecurityEnv };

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

let mediaCache: MediaEnv | undefined;

/**
 * Video-hosting settings (B5). Every value is optional, so this never throws for a missing key.
 */
export function mediaEnv(): MediaEnv {
  if (mediaCache) return mediaCache;
  const parsed = mediaEnvSchema.safeParse(process.env);
  if (!parsed.success) throw new Error(describeEnvError("media", parsed.error));
  mediaCache = parsed.data;
  return mediaCache;
}

/**
 * The Mux signing key, or null when this deployment has none.
 *
 * Both halves are needed or neither is usable, so a deployment with one and not the other is a
 * configuration mistake worth naming rather than a quiet fallback to "unsigned".
 */
export function muxSigningKey(): { keyId: string; privateKey: string } | null {
  const { MUX_SIGNING_KEY_ID: keyId, MUX_SIGNING_PRIVATE_KEY: privateKey } = mediaEnv();
  if (!keyId && !privateKey) return null;
  if (!keyId || !privateKey) {
    throw new Error(
      "Mux signing is half-configured: MUX_SIGNING_KEY_ID and MUX_SIGNING_PRIVATE_KEY must be set together.",
    );
  }
  return { keyId, privateKey };
}

let mailCache: MailEnv | undefined;

/** Email settings (B6). Every value is optional; the default is "no mail provider". */
export function mailEnv(): MailEnv {
  if (mailCache) return mailCache;
  const parsed = mailEnvSchema.safeParse(process.env);
  if (!parsed.success) throw new Error(describeEnvError("mail", parsed.error));
  mailCache = parsed.data;
  return mailCache;
}

let securityCache: SecurityEnv | undefined;

/** Bot-protection settings (B6.3). Optional: absent means "not configured", not "broken". */
export function securityEnv(): SecurityEnv {
  if (securityCache) return securityCache;
  const parsed = securityEnvSchema.safeParse(process.env);
  if (!parsed.success) throw new Error(describeEnvError("security", parsed.error));
  securityCache = parsed.data;
  return securityCache;
}
