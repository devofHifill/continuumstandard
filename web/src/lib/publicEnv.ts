/**
 * Environment values the **browser** is allowed to see (B0.3).
 *
 * Only `NEXT_PUBLIC_*` variables belong here, and each must be read as a complete literal
 * `process.env.NEXT_PUBLIC_X` expression — Next.js replaces those at build time by textual
 * substitution, so `process.env[name]` or any computed access would silently be undefined.
 *
 * Anything secret, or anything the browser has no business knowing, goes in
 * `src/server/env.ts` instead.
 */
export const publicEnv = {
  /**
   * The demo toolbar and the seeded test accounts. On by default so the mock build and the
   * client preview are usable; staging and production builds set this to "false" (B7.4).
   */
  demoTools: process.env.NEXT_PUBLIC_DEMO_TOOLS !== "false",
} as const;
