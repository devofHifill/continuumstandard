import "server-only";

/**
 * Reading what we can trust from a request.
 *
 * `x-forwarded-for` is set by whatever proxy sits in front of the app — Vercel's edge, or
 * Traefik on the preview VPS. A client can send the header itself, so the **last** hop is the
 * only part a proxy guarantees; we take the first entry anyway because that is the one
 * identifying the caller, and accept that rate limiting by IP is best-effort. It is a speed
 * bump, not an authorisation decision, and never the only control (B2.6).
 */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}
