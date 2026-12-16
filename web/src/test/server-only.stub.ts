/**
 * Stands in for the `server-only` package during tests.
 *
 * That package's whole job is to fail the build if a server module is imported from client
 * code. Vitest builds no client bundle, so importing the real thing would only prevent the
 * server modules from being tested. The guard still applies where it matters — `next build`
 * and the ESLint rule in `eslint.config.mjs`.
 */
export {};
