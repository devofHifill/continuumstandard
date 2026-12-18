import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Session } from "@/lib/types";
import { ApiDataService } from "./apiService";

/**
 * The session cache and the change notification (B7.2, B7.3).
 *
 * Everything else in this client is one request and one unwrap. These two are the parts with
 * actual behaviour, and both have a failure mode that is invisible until somebody uses the app:
 * a session that reads `null` too early bounces every user to the sign-in page on refresh, and a
 * notification sent when nothing changed turns `AuthGate` into an infinite loop.
 */

beforeAll(() => {
  vi.stubGlobal("window", { location: { origin: "http://localhost:3000" } });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.stubGlobal("window", { location: { origin: "http://localhost:3000" } });
});

const SESSION: Session = {
  userId: "usr-1",
  role: "FACILITY_ADMIN",
  facilityId: "fac-1",
  name: "Dana Whitfield",
  email: "dana@example.test",
};

/** Answer every request from a queue of handlers, so a test can change its mind mid-flight. */
function serve(handler: (path: string, init?: RequestInit) => Response | Promise<Response>) {
  const fake = vi.fn(async (input: URL | string, init?: RequestInit) =>
    handler(String(input), init),
  );
  vi.stubGlobal("fetch", fake);
  return fake;
}

const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const denied = () =>
  new Response(JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Please sign in again." } }), {
    status: 401,
  });

describe("the session, before the first answer arrives", () => {
  it("is undefined rather than null, which is the whole point of B7.2", async () => {
    // Never resolves, so the service stays in its starting state.
    serve(() => new Promise<Response>(() => {}));
    const service = new ApiDataService();
    // `AuthGate` redirects on exactly `session === null`. Returning null here would bounce every
    // signed-in user to /login on a hard refresh and straight back again.
    expect(service.getSession()).toBeUndefined();
    expect(service.getSession()).not.toBeNull();
  });

  it("becomes the session once the lookup lands", async () => {
    serve(() => ok({ session: SESSION }));
    const service = new ApiDataService();
    await service.ready;
    expect(service.getSession()).toEqual(SESSION);
  });

  it("becomes null for a signed-out visitor, because 401 is the normal answer there", async () => {
    serve(() => denied());
    const service = new ApiDataService();
    await service.ready;
    expect(service.getSession()).toBeNull();
  });

  it("stays unknown when the network failed, instead of claiming signed out", async () => {
    // The honest state is "we still don't know". Calling it `null` because the wifi dropped
    // would throw away a perfectly good session and send the user back to sign in.
    serve(() => {
      throw new TypeError("Failed to fetch");
    });
    const service = new ApiDataService();
    await service.ready;
    expect(service.getSession()).toBeUndefined();
  });

  it("does not ask at all during server rendering", async () => {
    // No cookie jar and nothing to ask. The hook already renders `undefined` there.
    vi.stubGlobal("window", undefined);
    const fake = serve(() => ok({ session: SESSION }));
    const service = new ApiDataService();
    await service.ready;
    expect(fake).not.toHaveBeenCalled();
    expect(service.getSession()).toBeUndefined();
  });
});

describe("refreshSession", () => {
  it("does not notify when nothing changed — the guard against an infinite loop", async () => {
    // `AuthGate` calls refreshSession from inside a subscribe callback. A notification on every
    // call would call it again, forever. The mock guards the same way, by comparing before it
    // stores. This test is the reason that comparison exists.
    serve(() => ok({ session: SESSION }));
    const service = new ApiDataService();
    await service.ready;

    const listener = vi.fn();
    service.subscribe(listener);
    await service.refreshSession();
    await service.refreshSession();
    expect(listener).not.toHaveBeenCalled();
  });

  it("compares by value, since every answer is a fresh object", async () => {
    serve(() => ok({ session: { ...SESSION } }));
    const service = new ApiDataService();
    await service.ready;
    const listener = vi.fn();
    service.subscribe(listener);
    await service.refreshSession();
    expect(listener).not.toHaveBeenCalled();
  });

  it("notifies when something the UI shows has actually changed", async () => {
    let name = "Dana Whitfield";
    serve(() => ok({ session: { ...SESSION, name } }));
    const service = new ApiDataService();
    await service.ready;

    const listener = vi.fn();
    service.subscribe(listener);
    name = "Dana Whitfield-Marsh";
    await service.refreshSession();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(service.getSession()?.name).toBe("Dana Whitfield-Marsh");
  });

  it("rethrows UNAUTHENTICATED so the caller can explain why it signed you out", async () => {
    let live = true;
    serve(() => (live ? ok({ session: SESSION }) : denied()));
    const service = new ApiDataService();
    await service.ready;

    live = false;
    // Swallowed, this would leave a deactivated account looking signed in. `AuthGate` needs the
    // error to tell "no longer valid" apart from a network problem (F2.7).
    await expect(service.refreshSession()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(service.getSession()).toBeNull();
  });
});

describe("signing in and out", () => {
  it("caches the session on login and tells the screens", async () => {
    serve((path) => (path.endsWith("/auth/session") ? denied() : ok({ session: SESSION })));
    const service = new ApiDataService();
    await service.ready;
    expect(service.getSession()).toBeNull();

    const listener = vi.fn();
    service.subscribe(listener);
    await service.login("dana@example.test", "pw");
    expect(service.getSession()).toEqual(SESSION);
    expect(listener).toHaveBeenCalled();
  });

  it("stays signed in when sign-out could not reach the server", async () => {
    let signingOut = false;
    serve(() => {
      if (signingOut) throw new TypeError("Failed to fetch");
      return ok({ session: SESSION });
    });
    const service = new ApiDataService();
    await service.ready;

    signingOut = true;
    const listener = vi.fn();
    service.subscribe(listener);
    await expect(service.logout()).rejects.toMatchObject({ code: "NETWORK" });
    // The first version of logout() cleared the cache in a `finally`. The session cookie is
    // httpOnly and was still valid, so the next page load asked /auth/session, got a 200, and
    // signed the user straight back in — a sign-out that undoes itself on refresh. Staying put
    // and reporting the failure is both honest and the rule every other request follows.
    expect(service.getSession()).toEqual(SESSION);
    expect(listener).not.toHaveBeenCalled();
  });

  it("clears the session when the server says it is already gone", async () => {
    let signingOut = false;
    serve(() => (signingOut ? denied() : ok({ session: SESSION })));
    const service = new ApiDataService();
    await service.ready;

    signingOut = true;
    // A 401 on sign-out means there is nothing left to revoke and nothing to retry.
    await expect(service.logout()).resolves.toBeUndefined();
    expect(service.getSession()).toBeNull();
  });

  it("clears the session on a successful sign-out", async () => {
    serve((path) => (path.endsWith("/auth/logout") ? ok({ ok: true }) : ok({ session: SESSION })));
    const service = new ApiDataService();
    await service.ready;

    const listener = vi.fn();
    service.subscribe(listener);
    await service.logout();
    expect(service.getSession()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("refreshing the screens after a change (B7.3)", () => {
  it("notifies after a mutation", async () => {
    serve(() => ok({ session: SESSION, facility: { id: "fac-2" } }));
    const service = new ApiDataService();
    await service.ready;

    const listener = vi.fn();
    service.subscribe(listener);
    await service.createFacility({ name: "F", contactName: "C", contactEmail: "c@example.test" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("does NOT notify when saving playback position", async () => {
    // Called every few seconds while a video plays. Refetching every query on the page at that
    // rate would make the player stutter, and nothing on screen depends on the saved position
    // except the player, which already knows.
    serve(() => ok({ session: SESSION, progress: { positionSec: 12 } }));
    const service = new ApiDataService();
    await service.ready;

    const listener = vi.fn();
    service.subscribe(listener);
    await service.saveProgress("mod-1", { positionSec: 12, furthestSec: 12 });
    expect(listener).not.toHaveBeenCalled();
  });

  it("stops notifying once a listener unsubscribes", async () => {
    serve(() => ok({ session: SESSION, facility: {} }));
    const service = new ApiDataService();
    await service.ready;

    const listener = vi.fn();
    const unsubscribe = service.subscribe(listener);
    unsubscribe();
    await service.createFacility({ name: "F", contactName: "C", contactEmail: "c@example.test" });
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("which facility a request is about", () => {
  it("uses the admin's own facility when none is named", async () => {
    const fake = serve(() => ok({ session: SESSION, summary: {} }));
    const service = new ApiDataService();
    await service.ready;
    await service.getFacilitySummary();
    // A Facility Admin's own id is also the only value the server would accept from them.
    expect(String(fake.mock.calls.at(-1)?.[0])).toBe("/api/v1/facilities/fac-1/summary");
  });

  it("refuses when a Super Admin names none, rather than sending a request that must fail", async () => {
    const superAdmin = { ...SESSION, role: "SUPER_ADMIN" as const, facilityId: null };
    serve(() => ok({ session: superAdmin, summary: {} }));
    const service = new ApiDataService();
    await service.ready;
    await expect(service.getFacilitySummary()).rejects.toThrow(/has to say which facility/);
  });
});
