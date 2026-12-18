import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ServiceError } from "../service";
import { request } from "./http";

/**
 * Turning an HTTP answer back into a `ServiceError` (B7.1).
 *
 * This is where the screens' behaviour is actually decided. `AuthGate` signs a user out on
 * `UNAUTHENTICATED` and deliberately does not on `NETWORK`, forms put a `VALIDATION` message
 * next to the field, and `NOT_FOUND` suppresses the "Try again" button. Getting the mapping
 * wrong would log somebody out of a training module because their train went into a tunnel.
 */

beforeAll(() => {
  vi.stubGlobal("window", { location: { origin: "http://localhost:3000" } });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

function answer(status: number, body?: string, init?: ResponseInit): ReturnType<typeof vi.fn> {
  // `null`, not `""`: the fetch spec forbids a body on a 204, and `new Response("", {status:204})`
  // throws — which, inside a stubbed fetch, surfaces as a bogus NETWORK error rather than as the
  // test bug it is. An empty string and no body are identical to this client either way, since
  // both read back as "".
  const fake = vi.fn(async () => new Response(body ? body : null, { status, ...init }));
  vi.stubGlobal("fetch", fake);
  return fake;
}

function failing(error: Error): ReturnType<typeof vi.fn> {
  const fake = vi.fn(async () => {
    throw error;
  });
  vi.stubGlobal("fetch", fake);
  return fake;
}

async function failure(promise: Promise<unknown>): Promise<ServiceError> {
  const result = await promise.then(() => undefined).catch((e: unknown) => e);
  expect(result).toBeInstanceOf(ServiceError);
  return result as ServiceError;
}

afterEach(() => {
  vi.stubGlobal("window", { location: { origin: "http://localhost:3000" } });
});

describe("how a request is made", () => {
  it("sends the session cookie and nothing else", async () => {
    const fake = answer(200, "{}");
    await request("GET", "/me/training");
    const [url, init] = fake.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/me/training");
    // same-origin, not include: the API is this app. `include` would send credentials to
    // whatever other origin a later refactor pointed this at.
    expect(init.credentials).toBe("same-origin");
    // No content-type on a GET, because there is no content.
    expect(init.headers).toBeUndefined();
    expect(init.body).toBeUndefined();
  });

  it("sends JSON when there is a body", async () => {
    const fake = answer(200, "{}");
    await request("POST", "/auth/login", { email: "a@b.test", password: "pw" });
    const init = fake.mock.calls[0][1] as RequestInit;
    expect(init.headers).toEqual({ "content-type": "application/json" });
    expect(JSON.parse(String(init.body))).toEqual({ email: "a@b.test", password: "pw" });
  });

  it("appends query parameters and drops the empty ones", async () => {
    const fake = answer(200, "{}");
    await request("GET", "/admin/activity", undefined, {
      query: { limit: 5, facilityId: undefined, type: null, q: "x" },
    });
    // `undefined` must not become the string "undefined", which the server would then try to
    // parse as a facility id and reject.
    expect(fake.mock.calls[0][0]).toBe("/api/v1/admin/activity?limit=5&q=x");
  });

  it("escapes a value that would otherwise change the URL", async () => {
    const fake = answer(200, "{}");
    await request("GET", "/auth/tokens/abc", undefined, { query: { purpose: "INVITE&admin=1" } });
    expect(fake.mock.calls[0][0]).toContain("purpose=INVITE%26admin%3D1");
  });
});

describe("mapping a failure to a ServiceError code", () => {
  it.each([
    [401, "UNAUTHENTICATED"],
    [403, "FORBIDDEN"],
    [404, "NOT_FOUND"],
    [422, "VALIDATION"],
    [400, "VALIDATION"],
    [500, "NETWORK"],
    [503, "NETWORK"],
    [418, "NETWORK"],
  ])("%s with no usable body becomes %s", async (status, code) => {
    answer(status, "");
    const error = await failure(request("GET", "/me/training"));
    expect(error.code).toBe(code);
  });

  it("trusts the code in the body over the status", async () => {
    // The two agree today. If they ever stop agreeing, the body is the one a person wrote on
    // purpose — and the handover says `code` is exactly one of the five.
    answer(500, JSON.stringify({ error: { code: "VALIDATION", message: "Enter a valid email." } }));
    const error = await failure(request("POST", "/auth/login", {}));
    expect(error.code).toBe("VALIDATION");
    expect(error.message).toBe("Enter a valid email.");
  });

  it("ignores a code it does not recognise and falls back to the status", async () => {
    answer(403, JSON.stringify({ error: { code: "TEAPOT", message: "No." } }));
    const error = await failure(request("GET", "/admin/leads"));
    expect(error.code).toBe("FORBIDDEN");
    expect(error.message).toBe("No.");
  });

  it("passes the server's message through as written", async () => {
    // §2 of the handover: the message is composed to be shown to the user as it is. A
    // validation message belongs next to the field, in the server's words, not reworded here.
    const message = "Keep the facility name under 120 characters.";
    answer(422, JSON.stringify({ error: { code: "VALIDATION", message } }));
    expect((await failure(request("POST", "/admin/facilities", {}))).message).toBe(message);
  });

  it("supplies a message only when there is none, and says what the code means", async () => {
    answer(404, JSON.stringify({ error: { code: "NOT_FOUND" } }));
    expect((await failure(request("GET", "/learners/x/report"))).message).toBe("That couldn't be found.");
    answer(403, JSON.stringify({ error: { code: "FORBIDDEN", message: "   " } }));
    expect((await failure(request("GET", "/admin/leads"))).message).toBe("You don't have access to that.");
  });

  it("survives an HTML error page from a proxy", async () => {
    // A 502 from nginx is not JSON. `response.json()` on it throws a parse error that says
    // nothing about what went wrong, which is why the body is read as text first.
    answer(502, "<html><head><title>502 Bad Gateway</title></head></html>");
    const error = await failure(request("GET", "/me/training"));
    expect(error.code).toBe("NETWORK");
    expect(error.message).toBe("Can't reach the server.");
  });
});

describe("when the request never completes", () => {
  it("reports a dropped connection as NETWORK, so the user stays signed in", async () => {
    // fetch only rejects when nothing came back at all: offline, DNS, a cancelled connection.
    // Every HTTP status, 500 included, resolves — so this branch is the real network.
    failing(new TypeError("Failed to fetch"));
    const error = await failure(request("GET", "/me/training"));
    expect(error.code).toBe("NETWORK");
    expect(error.message).toBe("Can't reach the server.");
  });

  it("distinguishes a cancelled request from an unreachable server", async () => {
    const aborted = new Error("The operation was aborted.");
    aborted.name = "AbortError";
    failing(aborted);
    expect((await failure(request("GET", "/me/training"))).message).toBe("The request was cancelled.");
  });
});

describe("a successful response", () => {
  it("returns the parsed body", async () => {
    answer(200, JSON.stringify({ items: [{ id: "a" }] }));
    expect(await request<{ items: unknown[] }>("GET", "/me/training")).toEqual({ items: [{ id: "a" }] });
  });

  it("tolerates an empty body, for the endpoints that answer with nothing", async () => {
    answer(204, "");
    expect(await request("POST", "/auth/logout")).toBeUndefined();
  });

  it("accepts any 2xx, since a create answers 201", async () => {
    answer(201, JSON.stringify({ facility: { id: "fac-1" } }));
    expect(await request<{ facility: { id: string } }>("POST", "/admin/facilities", {})).toEqual({
      facility: { id: "fac-1" },
    });
  });
});
