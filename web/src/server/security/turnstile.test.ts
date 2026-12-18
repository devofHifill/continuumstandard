import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Turnstile verification (B6.3).
 *
 * The interesting cases are the three refusals and the two "let it through"s, because which is
 * which was a judgement call rather than an obvious default \u2014 see the reasoning in the module.
 */

const env = vi.hoisted(() => ({ secret: undefined as string | undefined }));
vi.mock("../env", () => ({ securityEnv: () => ({ TURNSTILE_SECRET_KEY: env.secret }) }));

const { verifyTurnstile } = await import("./turnstile");

const ok = (body: unknown) => ({ ok: true, json: async () => body }) as Response;

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("with no secret configured", () => {
  it("lets the request through rather than taking the contact form down", async () => {
    // Deliberately unlike the mail transport, which refuses when unconfigured. A refused email
    // is an invitation nobody receives; a refused demo request is a prospective client told the
    // form is broken. The rate limit and honeypot still apply, and a person reads every lead.
    env.secret = undefined;
    await expect(verifyTurnstile(undefined, "1.2.3.4")).resolves.toEqual({ ok: true, skipped: true });
  });

  it("does not call Cloudflare at all", async () => {
    env.secret = undefined;
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await verifyTurnstile("some-token", null);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("with a secret configured", () => {
  beforeEach(() => {
    env.secret = "secret-key";
  });

  it("refuses a request that brought no token", async () => {
    // A configured check that waves missing tokens through is not a check.
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(verifyTurnstile(undefined, "1.2.3.4")).resolves.toEqual({ ok: false, reason: "no-token" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("accepts what Cloudflare accepts", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok({ success: true }));
    await expect(verifyTurnstile("t", "1.2.3.4")).resolves.toEqual({ ok: true, skipped: false });
  });

  it("refuses what Cloudflare refuses, and keeps the reason", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok({ success: false, "error-codes": ["invalid-input-response"] }));
    await expect(verifyTurnstile("t", null)).resolves.toEqual({
      ok: false,
      reason: "invalid-input-response",
    });
  });

  it("sends the secret and the token, and the IP when it has one", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok({ success: true }));
    await verifyTurnstile("the-token", "9.9.9.9");
    const body = String((fetchSpy.mock.calls[0][1] as RequestInit).body);
    expect(body).toContain("secret=secret-key");
    expect(body).toContain("response=the-token");
    expect(body).toContain("remoteip=9.9.9.9");
  });

  it("omits remoteip when the IP is unknown rather than sending a placeholder", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok({ success: true }));
    await verifyTurnstile("t", null);
    expect(String((fetchSpy.mock.calls[0][1] as RequestInit).body)).not.toContain("remoteip");
  });

  it("refuses when siteverify answers with an HTTP error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, status: 400 } as Response);
    await expect(verifyTurnstile("t", null)).resolves.toEqual({ ok: false, reason: "siteverify-http-400" });
  });

  it("fails OPEN when Cloudflare cannot be reached, and says so in the log", async () => {
    // An outage at a third party should not take the client's contact form down with it. The
    // other two defences still apply. Logged as an error so an outage is not invisible.
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network down"));
    await expect(verifyTurnstile("t", null)).resolves.toEqual({ ok: true, skipped: true });
    expect(console.error).toHaveBeenCalled();
  });
});
