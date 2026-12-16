import "server-only";
import { ServiceError } from "@/lib/data/service";
import { readSessionToken } from "../auth/cookies";
import type { RequestContext } from "../db/context";
import { resolveSession } from "../services/auth";
import { isSameOrigin } from "./csrf";
import { errorResponse, json, unauthenticated } from "./errors";

/**
 * The route wrapper every endpoint goes through (B2.8, B3.1–B3.2).
 *
 * It does the four things that would otherwise be repeated, and forgotten, in every handler:
 * reject cross-site writes, resolve who is calling, turn a thrown `ServiceError` into the
 * right status, and keep responses out of caches.
 *
 * `route` is for endpoints anyone may call; `authedRoute` requires a session and hands the
 * handler a `RequestContext` — the **only** source of a caller's facility id. A facility that
 * arrived in the request body or query string is never trusted (handover §2).
 */

type Handler = (request: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
type AuthedHandler = (
  request: Request,
  args: { context: RequestContext; params: Promise<Record<string, string>> },
) => Promise<Response>;

export function route(handler: Handler): Handler {
  return async (request, ctx) => {
    try {
      if (!isSameOrigin(request)) {
        return errorResponse(
          new ServiceError("FORBIDDEN", "This request didn't come from the app."),
        );
      }
      return await handler(request, ctx);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function authedRoute(handler: AuthedHandler): Handler {
  return route(async (request, ctx) => {
    const session = await resolveSession(await readSessionToken());
    if (!session) throw unauthenticated();

    return handler(request, {
      context: {
        userId: session.userId,
        role: session.role,
        facilityId: session.facilityId,
      },
      params: ctx.params,
    });
  });
}

/** Parse a JSON body, failing as VALIDATION rather than as a 500. */
export async function readJson<T>(request: Request, parse: (value: unknown) => T): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ServiceError("VALIDATION", "Expected a JSON body.");
  }
  return parse(raw);
}

export { json };
