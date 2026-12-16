import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Keep server-only code out of the browser bundle (B0.2).
 *
 * `src/components/**` and `src/lib/**` are where client code lives, so nothing there may
 * import `src/server`. Route handlers, `proxy.ts`, server components under `src/app` and
 * modules inside `src/server` itself are allowed — see `src/server/README.md`.
 *
 * The real guarantee is `import "server-only"` inside each server module (the build fails
 * on a client import). This rule exists to fail earlier, in the editor.
 */
const serverBoundary = {
  files: ["src/components/**/*.{ts,tsx}", "src/lib/**/*.{ts,tsx}"],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: ["@/server", "@/server/**", "**/server/**"],
            message:
              "src/server is server-only. Client code must reach the backend through DataService (src/lib/data), not by importing server modules.",
          },
        ],
      },
    ],
  },
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  serverBoundary,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
