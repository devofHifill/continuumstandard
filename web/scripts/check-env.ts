/**
 * `npm run check:env` — validate the environment this machine (or this deployment) would
 * actually run with, and say exactly what is missing (B0.3).
 *
 * Loads `.env*` the same way Next.js does, through @next/env, then applies the schemas from
 * `src/server/env.schema.ts` — the same rules the server enforces at runtime.
 */
import { fileURLToPath } from "node:url";
import { loadEnvConfig } from "@next/env";
import {
  appEnvSchema,
  dbEnvSchema,
  describeEnvError,
  mailEnvSchema,
  mediaEnvSchema,
} from "../src/server/env.schema";

// fileURLToPath, not URL.pathname: on Windows the latter yields "/D:/..." which fs rejects.
const projectDir = fileURLToPath(new URL("..", import.meta.url));
loadEnvConfig(projectDir, process.env.NODE_ENV !== "production", {
  info: () => {},
  error: console.error,
});

let failed = false;

for (const [what, schema] of [
  ["server", appEnvSchema],
  ["database", dbEnvSchema],
  ["video hosting", mediaEnvSchema],
  ["email", mailEnvSchema],
] as const) {
  const parsed = schema.safeParse(process.env);
  if (parsed.success) {
    console.log(`✓ ${what} environment is valid`);
    for (const [key, value] of Object.entries(parsed.data)) {
      console.log(`    ${key} = ${show(key, value)}`);
    }
    if (what === "email") {
      const t = process.env.MAIL_TRANSPORT ?? "none";
      console.log(
        t === "none"
          ? "    \u2192 No mail provider: invites, resets and lead notifications will not be delivered (B6.1)."
          : t === "log"
            ? "    \u2192 Mail goes to the server log. Local development only \u2014 it refuses to run elsewhere."
            : `    \u2192 Mail goes out through ${t}.`,
      );
      // Being configured is not the same as arriving. SPF and DKIM live in the client's DNS and
      // nothing here can see them, so the one thing this script can do is refuse to let a green
      // tick imply that mail is landing in inboxes (B6.1).
      if (t === "postmark" || t === "resend") {
        console.log(
          `    \u2192 Check SPF and DKIM for ${process.env.MAIL_FROM?.split("@")[1] ?? "the sending domain"} ` +
            `name ${t}. Unverified, the mail sends and is then binned by the recipient.`,
        );
      }
    }
    if (what === "video hosting") {
      const configured = Boolean(process.env.MUX_SIGNING_KEY_ID && process.env.MUX_SIGNING_PRIVATE_KEY);
      console.log(
        configured
          ? "    \u2192 Mux signing is configured: videos held by Mux will play."
          : "    \u2192 No Mux signing key: only videos with a direct link will play (fine for local work).",
      );
    }
  } else {
    failed = true;
    console.error(`✗ ${describeEnvError(what, parsed.error)}`);
  }
}

/**
 * What is safe to print.
 *
 * A connection string carries a password and a signing key *is* the secret, so neither is
 * echoed. The point of this script is to say whether a value is present and well-formed, which
 * never requires showing it — and a terminal's scrollback outlives the command.
 */
function show(key: string, value: unknown): string {
  if (key === "DATABASE_URL") return redact(String(value));
  if (key === "MUX_SIGNING_PRIVATE_KEY") return `set (${String(value).length} characters, not shown)`;
  if (key === "MAIL_API_KEY") return `set (${String(value).length} characters, not shown)`;
  return String(value);
}

/** postgresql://user:secret@host:5432/db  →  postgresql://user:***@host:5432/db */
function redact(url: string): string {
  return url.replace(/:\/\/([^:/@]+):[^@]*@/, "://$1:***@");
}

process.exit(failed ? 1 : 0);
