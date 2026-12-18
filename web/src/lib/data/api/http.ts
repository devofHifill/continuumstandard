import { ServiceError, type ServiceErrorCode } from "../service";

/**
 * The one place that talks to the API over HTTP (B7.1).
 *
 * Every method of `ApiDataService` goes through `request`, so the rules about credentials,
 * error translation and what counts as a network failure are written once instead of fifty
 * times. The screens are unchanged by design: they already handle `ServiceError`, and this
 * file's whole job is to turn an HTTP answer back into one.
 */

const BASE = "/api/v1";

/**
 * The five codes the UI understands, as `docs/BACKEND_HANDOVER.md` §2 defines them.
 *
 * The server sends the code in the body, so it is **trusted in preference to the status**: the
 * two agree today, and if they ever stop agreeing, the body is the one written on purpose. The
 * status mapping below is the fallback for an answer with no usable body at all — a proxy's
 * 502 page, say, which no application wrote.
 */
const CODES = new Set<string>(["UNAUTHENTICATED", "FORBIDDEN", "NOT_FOUND", "VALIDATION", "NETWORK"]);

function codeForStatus(status: number): ServiceErrorCode {
  if (status === 401) return "UNAUTHENTICATED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "NOT_FOUND";
  // 400 as well as 422: the contract says 422, and a 400 from a framework-level body parse
  // failure is still the user's input being wrong rather than the network being broken.
  if (status === 400 || status === 422) return "VALIDATION";
  return "NETWORK";
}

/** What the server sends when something went wrong. */
interface ErrorEnvelope {
  error?: { code?: unknown; message?: unknown };
}

export interface RequestOptions {
  /** Query parameters. Undefined and null values are dropped rather than sent as "undefined". */
  query?: Record<string, string | number | boolean | undefined | null>;
}

/**
 * Make one request and return the parsed body.
 *
 * **Failures become `ServiceError`, never a rejected fetch.** A screen that has to tell the
 * difference between "forbidden" and "the wifi dropped" cannot be asked to inspect a
 * `TypeError`, and `AuthGate` in particular depends on it: a `NETWORK` error must leave the
 * user signed in, while `UNAUTHENTICATED` signs them out. Getting that distinction wrong would
 * log people out of a training module because a train went into a tunnel.
 */
export async function request<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  options: RequestOptions = {},
): Promise<T> {
  // A relative URL, deliberately. The API is served by this same app, so there is no origin to
  // name — and not reading `window.location` keeps this module free of a browser global it does
  // not otherwise need, which is also what lets it be tested without a DOM.
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== null) query.set(key, String(value));
  }
  const url = `${BASE}${path}${query.size ? `?${query}` : ""}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      // The session is an httpOnly cookie (B2), so the browser attaches it and this client
      // never sees a token. `same-origin` rather than `include`: the API is served by this very
      // app, and `include` would also send credentials to any other origin a future refactor
      // pointed this at.
      credentials: "same-origin",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    // fetch only rejects when the request never completed: offline, DNS, CORS, an aborted
    // connection. Every HTTP status, 500 included, resolves.
    throw new ServiceError(
      "NETWORK",
      error instanceof Error && error.name === "AbortError"
        ? "The request was cancelled."
        : "Can't reach the server.",
    );
  }

  const text = await response.text();
  const parsed = text ? safeParse(text) : undefined;

  if (!response.ok) throw errorFrom(response.status, parsed);

  // A 204, or a body-less 200 from an endpoint that answers `{ ok: true }` — callers that
  // expect nothing pass `void` and ignore this.
  return (parsed ?? undefined) as T;
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // An HTML error page from a proxy, or a truncated response. Deliberately not an error here:
    // `errorFrom` still produces something useful from the status alone, and a successful
    // response with an unparseable body is a bug worth surfacing as NETWORK rather than as a
    // confusing "cannot read property of undefined" three layers up.
    return undefined;
  }
}

/**
 * Turn a failed response into the right `ServiceError`.
 *
 * The message is passed through **as written**, because the handover's §2 says it is composed
 * to be shown to the user as it is — a validation message belongs next to the field, in the
 * server's words. Only when there is no message does this substitute one, and then it says
 * what the code means rather than inventing a reason.
 */
function errorFrom(status: number, parsed: unknown): ServiceError {
  const envelope = (parsed ?? {}) as ErrorEnvelope;
  const raw = envelope.error?.code;
  const code = typeof raw === "string" && CODES.has(raw) ? (raw as ServiceErrorCode) : codeForStatus(status);
  const message = envelope.error?.message;
  if (typeof message === "string" && message.trim()) return new ServiceError(code, message);
  return new ServiceError(code, defaultMessage(code));
}

function defaultMessage(code: ServiceErrorCode): string {
  switch (code) {
    case "UNAUTHENTICATED":
      return "Please sign in again.";
    case "FORBIDDEN":
      return "You don't have access to that.";
    case "NOT_FOUND":
      return "That couldn't be found.";
    case "VALIDATION":
      return "Please check what you entered.";
    case "NETWORK":
      return "Can't reach the server.";
  }
}
