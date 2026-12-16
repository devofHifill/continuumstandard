import "server-only";
import { unstable_rethrow } from "next/navigation";
import { ServiceError, type ServiceErrorCode } from "@/lib/data/service";

/**
 * Turning a domain error into an HTTP response (B3.2, brought forward for B2).
 *
 * The frontend already understands five `ServiceError` codes (handover §2), so the API's job
 * is to produce exactly those — the screens then behave the same whether they are talking to
 * the mock or to the real server.
 *
 * Services throw `ServiceError`; they never know about HTTP. This is the only place the two
 * meet.
 */

const STATUS: Record<ServiceErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 422,
  // A service should never raise this: it is what the *client* reports when the server could
  // not be reached at all. Mapped so the type is exhaustive.
  NETWORK: 503,
};

export interface ErrorBody {
  error: { code: ServiceErrorCode; message: string };
}

export function errorResponse(e: unknown): Response {
  if (e instanceof ServiceError) {
    return json({ error: { code: e.code, message: e.message } }, STATUS[e.code]);
  }

  // Some of what reaches here is Next's own control flow, not a failure: `redirect()`,
  // `notFound()` and a request-time API such as `cookies()` all work by throwing. Swallowing
  // one breaks the framework quietly — during the first build this caught a prerender
  // bail-out from `cookies()` and logged it as an application error. `unstable_rethrow`
  // passes those back to Next and returns for everything else.
  unstable_rethrow(e);

  // A genuine failure: log it for us, tell the caller nothing. A stack trace or a Postgres
  // message in a response body is a gift to an attacker.
  console.error("Unhandled API error:", e);
  return json(
    { error: { code: "NETWORK", message: "Something went wrong. Please try again." } },
    500,
  );
}

export function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      // API responses are per-user and must never be held by a shared cache.
      "cache-control": "no-store",
      ...headers,
    },
  });
}

/** Shorthands, so services read as domain rules rather than as HTTP. */
export const unauthenticated = (m = "Please sign in to continue.") =>
  new ServiceError("UNAUTHENTICATED", m);
export const forbidden = (m = "You don't have access to this.") => new ServiceError("FORBIDDEN", m);
export const notFound = (m = "Not found.") => new ServiceError("NOT_FOUND", m);
export const validation = (m: string) => new ServiceError("VALIDATION", m);
