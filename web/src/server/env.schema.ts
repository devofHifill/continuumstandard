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

/**
 * Video hosting (B5, decision BD7).
 *
 * **Every field is optional, and that is the design.** Local development, the client preview and
 * the whole test suite run on the seed's plain HLS files, which need no account at all. Making
 * these required would mean nobody could start the app without a Mux subscription — and a Mux
 * asset only appears once someone uploads one through the editor.
 *
 * The cost of optional is that a missing key becomes a runtime failure instead of a startup one,
 * so `toPlayableVideo` raises a NETWORK error naming the missing configuration rather than
 * letting a learner watch a spinner. `check:env` reports which half of video hosting is set up.
 */
export const mediaEnvSchema = z.object({
  /**
   * The **signing** key's id. Mux keeps these separate from API tokens: an API token manages
   * assets, a signing key proves to Mux's edge that a particular viewer may watch. Using one
   * where the other belongs is the usual first mistake.
   */
  MUX_SIGNING_KEY_ID: z.string().trim().min(1).optional(),

  /**
   * The signing private key: a PEM, or the base64 of a PEM, exactly as Mux gives it. Mux shows
   * it once, when the key is created.
   */
  MUX_SIGNING_PRIVATE_KEY: z.string().trim().min(1).optional(),

  /**
   * How long past a video's own length a playback token stays valid, in seconds.
   *
   * Mux requires the expiry to be beyond now plus the duration, or later segments fail to load,
   * so this is slack on top of the video's length rather than the lifetime itself. It is in the
   * environment because the right answer depends on how people actually watch: a short training
   * clip and a ninety-minute session want different margins.
   */
  MUX_PLAYBACK_SLACK_SEC: z.coerce.number().int().positive().max(24 * 60 * 60).default(2 * 60 * 60),
});

export type MediaEnv = z.infer<typeof mediaEnvSchema>;

/**
 * Transactional email (B6, decision BD9).
 *
 * Optional, like the media settings and for the same reason: local development, the client
 * preview and the tests all run without a mail provider, and B6.1 cannot even start until the
 * client's DNS carries SPF and DKIM records — nor has BD9 chosen between Postmark and Resend.
 *
 * What is *not* optional is being clear about which of those is true. `MAIL_TRANSPORT=log` is
 * local-only and refuses elsewhere; `none` refuses everywhere, naming what is missing. Neither
 * ever drops a message quietly.
 */
export const mailEnvSchema = z.object({
  /**
   * How mail leaves this deployment.
   *
   * `log`      — write it to the server log; local development only, and enforced as such.
   * `none`     — do not send, and raise when something tries. The default, because a deployment
   *              that has not configured mail has not configured mail.
   * `postmark` — Postmark's Email API (B6.1).
   * `resend`   — Resend's send endpoint (B6.1).
   *
   * **Both providers are built and neither is chosen** — BD9 named the pair and the decision is
   * the client's, since it is their account and their domain. Setting this is the whole of
   * switching between them; see `mail/providers.ts`.
   */
  MAIL_TRANSPORT: z.enum(["log", "none", "postmark", "resend"]).default("none"),

  /**
   * The From address. Must be on a domain whose SPF and DKIM records name the provider, or the
   * mail will be sent and then quietly binned by the recipient — the worst of both outcomes.
   */
  MAIL_FROM: z.email("must be an email address, e.g. noreply@example.com").optional(),

  /** Where demo-request notifications go (B6.3). Several addresses, comma-separated. */
  MAIL_LEADS_TO: z.string().trim().min(1).optional(),

  /**
   * The provider's API key — Postmark's server token, or Resend's `re_…` key.
   *
   * One variable for either provider rather than `POSTMARK_SERVER_TOKEN` and `RESEND_API_KEY`
   * side by side, because only one can be in use at a time and two names invite the deployment
   * where both are set and the wrong one is live.
   */
  MAIL_API_KEY: z.string().trim().min(1).optional(),

  /**
   * Postmark's message stream. Ignored by Resend, which has no equivalent.
   *
   * `outbound` is Postmark's default transactional stream. It is named explicitly because the
   * alternative is a reset email classified as a broadcast and filtered as bulk.
   */
  MAIL_MESSAGE_STREAM: z.string().trim().min(1).default("outbound"),
}).superRefine((value, ctx) => {
  // Checked here rather than at the first send, so `check:env` and the server's own start-up
  // both fail on an incomplete configuration. The alternative is a deployment that looks healthy
  // until somebody adds their first learner.
  const needsProvider = value.MAIL_TRANSPORT === "postmark" || value.MAIL_TRANSPORT === "resend";
  if (needsProvider && !value.MAIL_API_KEY) {
    ctx.addIssue({
      code: "custom",
      path: ["MAIL_API_KEY"],
      message: `is required when MAIL_TRANSPORT=${value.MAIL_TRANSPORT}`,
    });
  }
  if (needsProvider && !value.MAIL_FROM) {
    ctx.addIssue({
      code: "custom",
      path: ["MAIL_FROM"],
      message:
        `is required when MAIL_TRANSPORT=${value.MAIL_TRANSPORT}, and must be on a domain whose ` +
        `SPF and DKIM records name the provider`,
    });
  }
});

export type MailEnv = z.infer<typeof mailEnvSchema>;

/**
 * Bot and abuse protection (B6.3, decision BD13).
 *
 * Optional, and unlike mail a missing value does **not** stop the endpoint working — see the
 * reasoning in `server/security/turnstile.ts`. The short version: a refused invitation is an
 * email nobody gets, while a refused demo request is a prospective client told the form is
 * broken, and the rate limit and honeypot need no account at all.
 */
export const securityEnvSchema = z.object({
  /**
   * Turnstile's **secret** key, the server half. The widget's site key is public and belongs in
   * a NEXT_PUBLIC_ variable when the form is wired up (B7).
   *
   * When this is set, verification is enforced: a request with no token is refused, because a
   * configured check that waves missing tokens through is not a check.
   */
  TURNSTILE_SECRET_KEY: z.string().trim().min(1).optional(),
});

export type SecurityEnv = z.infer<typeof securityEnvSchema>;
