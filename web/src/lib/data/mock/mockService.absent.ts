import { ServiceError } from "../service";
/**
 * What `./mockService` becomes in a deployed build (B7.4).
 *
 * `next.config.ts` aliases the mock service to this file when the app talks to the real API and
 * the demo tools are off — the one configuration that actually ships. The point is not the
 * service itself but what it drags in: `mockService` imports the store, the store imports the
 * seed, and **the seed holds the shared demo password**. A production bundle containing
 * `Demo#2026` and every seeded address was the finding that made B7.4 more than a UI change.
 *
 * `index.ts` chooses between the two services with a condition that is statically false in this
 * build, so this class is never constructed. It still refuses rather than returning empty data:
 * if the alias were ever applied to the wrong configuration, "every list is empty" is a far
 * harder diagnosis than a message naming the build flag.
 */
export class MockDataService {
  constructor() {
    throw new ServiceError(
      "FORBIDDEN",
      "The mock data service is not part of this build (NEXT_PUBLIC_DATA_SOURCE=api with the " +
        "demo tools off). This build talks to the real API.",
    );
  }
}
// The alias replaces a module, so anything `./mockService` exports and something else imports
// has to exist here too. Today that is the class above and these two, used only by `mock/demo`
// — which is itself aliased away in this configuration, so they exist for the next person who
// adds an import, not for any code path that runs. They take no parameters because nothing
// type-checks an aliased module against its call sites; the real signatures are in
// `mockService.ts`.
export function findByEmail(): undefined {
  return undefined;
}
export function startSession(): never {
  throw new ServiceError("FORBIDDEN", "Demo sign-in is not part of this build.");
}
