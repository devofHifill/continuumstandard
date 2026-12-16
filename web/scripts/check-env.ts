/**
 * `npm run check:env` — validate the environment this machine (or this deployment) would
 * actually run with, and say exactly what is missing (B0.3).
 *
 * Loads `.env*` the same way Next.js does, through @next/env, then applies the schemas from
 * `src/server/env.schema.ts` — the same rules the server enforces at runtime.
 */
import { fileURLToPath } from "node:url";
import { loadEnvConfig } from "@next/env";
import { appEnvSchema, dbEnvSchema, describeEnvError } from "../src/server/env.schema";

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
] as const) {
  const parsed = schema.safeParse(process.env);
  if (parsed.success) {
    console.log(`✓ ${what} environment is valid`);
    for (const [key, value] of Object.entries(parsed.data)) {
      // Never print a connection string: it carries the password.
      const shown = key === "DATABASE_URL" ? redact(String(value)) : String(value);
      console.log(`    ${key} = ${shown}`);
    }
  } else {
    failed = true;
    console.error(`✗ ${describeEnvError(what, parsed.error)}`);
  }
}

/** postgresql://user:secret@host:5432/db  →  postgresql://user:***@host:5432/db */
function redact(url: string): string {
  return url.replace(/:\/\/([^:/@]+):[^@]*@/, "://$1:***@");
}

process.exit(failed ? 1 : 0);
