import type { NextConfig } from "next";

/**
 * Demo tooling, and whether it is in the build at all (B7.4).
 *
 * Every demo affordance was already hidden behind `DEMO_TOOLS_ENABLED` at runtime. Measuring the
 * output showed that was not the same thing: a build with `NEXT_PUBLIC_DEMO_TOOLS=false` still
 * contained the seeded account list, the one-click sign-in and the demo password, because five
 * always-shipping components import `mock/demo` at the top level and a hidden branch does not
 * remove a module from the graph.
 *
 * So the module is swapped at build time for an inert one. Deterministic, rather than hoping a
 * minifier folds a condition across module boundaries — the first attempt assumed it would, and
 * rebuilding with the flag read as a literal `process.env` expression changed nothing.
 *
 * The second alias is the same idea one level down, and the reason it exists is that the first
 * one is not enough: the mock's seed is where the shared demo password lives, and `index.ts`
 * pulls the whole mock service in regardless of any flag.
 *
 * It applies **only to a deployed build** — the API in use *and* the demo tools off. That is not
 * caution for its own sake: with the demo tools on, `mock/demo` is the real module and imports
 * `findByEmail` and `startSession` from the mock service, so removing it would break the
 * API-plus-demo-tools combination that is useful for exactly the local verification this change
 * was tested with. Narrowing the condition to the configuration that ships leaves every other
 * combination behaving as it does today.
 */
const DEMO_TOOLS = process.env.NEXT_PUBLIC_DEMO_TOOLS !== "false";
const USES_API = process.env.NEXT_PUBLIC_DATA_SOURCE === "api";

const resolveAlias: Record<string, string> = {};
if (!DEMO_TOOLS) {
  // The helpers, and the two components whose own markup would otherwise ship as dead text.
  resolveAlias["@/lib/data/mock/demo"] = "./src/lib/data/mock/demo.disabled.ts";
  resolveAlias["@/components/DemoToolbar"] = "./src/components/DemoToolbar.absent.tsx";
  resolveAlias["@/components/demo/DemoAccounts"] = "./src/components/demo/DemoAccounts.absent.tsx";
}
if (USES_API && !DEMO_TOOLS) {
  resolveAlias["./mock/mockService"] = "./src/lib/data/mock/mockService.absent.ts";
}

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone", 
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  // Keep the dev badge clear of the user menu (top right) and the demo toolbar (bottom right).
  devIndicators: { position: "bottom-left" },
  experimental: {
    instantInsights: {
      // Signed-in pages sit behind a *client-side* guard while auth is mocked in the browser,
      // so the server can't prerender them and automatic validation reports every one as
      // "dropped". Validate only segments that opt in with `export const instant`.
      // Revisit when the real backend moves session checks to the server.
      validationLevel: "manual-warning",
    },
  },
  turbopack: {
    resolveAlias,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
