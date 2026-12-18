import type { Role, Session } from "@/lib/types";
import { ServiceError } from "../service";

/**
 * What `./demo` becomes in a build with the demo tools off (B7.4).
 *
 * `next.config.ts` aliases `@/lib/data/mock/demo` to this file when
 * `NEXT_PUBLIC_DEMO_TOOLS=false`, which is the difference between the demo tooling being
 * *disabled* and being *absent*. That distinction turned out to matter: the five components that
 * show demo affordances already guarded every one of them behind `DEMO_TOOLS_ENABLED`, and a
 * build with the flag off still shipped the seeded account list, the one-click sign-in and the
 * demo password in its JavaScript. Hiding a thing in the UI does not remove it from the bundle.
 *
 * An alias rather than a refactor of those five components, for two reasons. It is
 * **deterministic** — it does not depend on a minifier proving a branch unreachable across
 * module boundaries, which is exactly what the first attempt at this assumed and measurement
 * disproved. And it leaves the demo build, which the client previews, completely untouched.
 * `vitest.config.ts` already aliases `server-only` to a stub for the same kind of reason.
 *
 * Every export matches `./demo`'s shape, so nothing above it needs to know which one it got.
 * `DEMO_TOOLS_ENABLED` is `false` here, so in practice none of the functions is ever reached —
 * and they throw rather than returning something plausible, because a demo helper that quietly
 * returns an empty list in a deployed build would look like a working feature with no data.
 */

export const DEMO_TOOLS_ENABLED = false;

export interface DemoAccount {
  email: string;
  name: string;
  role: Role;
  facilityName: string | null;
  status: string;
}

function absent(name: string): never {
  throw new ServiceError(
    "FORBIDDEN",
    `${name}() is demo tooling and is not part of this build (NEXT_PUBLIC_DEMO_TOOLS=false).`,
  );
}

export function listDemoAccounts(): DemoAccount[] {
  return absent("listDemoAccounts");
}

export function demoSignIn(): Promise<Session> {
  return absent("demoSignIn");
}

/**
 * The demo outbox reader.
 *
 * Worth naming explicitly: in the demo build this returns the invite or reset link that the
 * mock "emailed", so the screen can show it. That is a live set-password link rendered into a
 * page, which is exactly right for a demo with no mail provider and exactly wrong anywhere else.
 */
export function latestEmailTo(): undefined {
  return absent("latestEmailTo");
}

export function getNetworkFailure(): boolean {
  return false;
}

export function resetDemoData(): Promise<void> {
  return absent("resetDemoData");
}

export function setNetworkFailure(): void {
  absent("setNetworkFailure");
}
