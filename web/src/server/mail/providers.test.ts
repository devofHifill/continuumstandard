import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The two real mail providers (B6.1).
 *
 * There is no account for either, so what can be tested is everything up to the wire: the URL,
 * the authentication header, the exact field names each API expects, and — the part worth most —
 * what happens when the answer is not a success. The failure paths are the reason this is a
 * transport at all, and they are the ones nobody exercises by hand.
 *
 * `fetch` is replaced rather than intercepted, so a mistake in a field name shows up here as a
 * failed assertion rather than in six months as a provider rejecting a password reset.
 */

const env = vi.hoisted(() => ({
  from: "noreply@continuum.test" as string | undefined,
  key: "test-key" as string | undefined,
  stream: "outbound",
}));

vi.mock("../env", () => ({
  mailEnv: () => ({
    MAIL_FROM: env.from,
    MAIL_API_KEY: env.key,
    MAIL_MESSAGE_STREAM: env.stream,
  }),
}));

const { postmarkTransport, resendTransport } = await import("./providers");

const envelope = {
  to: "alex@example.test",
  subject: "Your invite",
  text: "Open https://continuum.test/invite/secret-token",
  html: "<p>Open https://continuum.test/invite/secret-token</p>",
  replyTo: "lead@example.test",
};

function answerWith(status: number, body: string): ReturnType<typeof vi.fn> {
  const fake = vi.fn(async () => new Response(body, { status }));
  vi.stubGlobal("fetch", fake);
  return fake;
}

function sentBody(fake: ReturnType<typeof vi.fn>): Record<string, unknown> {
  const init = fake.mock.calls[0][1] as RequestInit;
  return JSON.parse(String(init.body)) as Record<string, unknown>;
}

function sentHeaders(fake: ReturnType<typeof vi.fn>): Record<string, string> {
  const init = fake.mock.calls[0][1] as RequestInit;
  return init.headers as Record<string, string>;
}

/**
 * Run a send that is expected to fail, and hand back the error.
 *
 * `.catch(e => e)` alone types as `void | Error`, since a successful send resolves to nothing —
 * so this asserts the failure happened before anything reads the message off it. A test that
 * silently inspected `undefined.message` would be a test that passed for the wrong reason.
 */
async function failure(send: Promise<void>): Promise<Error> {
  const result = await send.then(() => undefined).catch((error: unknown) => error);
  expect(result).toBeInstanceOf(Error);
  return result as Error;
}

afterEach(() => {
  vi.unstubAllGlobals();
  env.key = "test-key";
  env.from = "noreply@continuum.test";
});

describe("Postmark", () => {
  it("sends the fields Postmark's API actually names", async () => {
    const fake = answerWith(200, JSON.stringify({ ErrorCode: 0, Message: "OK", MessageID: "abc" }));
    await postmarkTransport.send(envelope);

    expect(fake.mock.calls[0][0]).toBe("https://api.postmarkapp.com/email");
    expect(sentHeaders(fake)["x-postmark-server-token"]).toBe("test-key");

    // Postmark's field names are capitalised and case-sensitive. Asserting them individually
    // means a rename reads as "ReplyTo is missing", not "the request failed".
    const body = sentBody(fake);
    expect(body.From).toBe("noreply@continuum.test");
    expect(body.To).toBe("alex@example.test");
    expect(body.Subject).toBe("Your invite");
    expect(body.TextBody).toBe(envelope.text);
    expect(body.HtmlBody).toBe(envelope.html);
    expect(body.ReplyTo).toBe("lead@example.test");
    expect(body.MessageStream).toBe("outbound");
  });

  it("turns tracking off, because a pixel would report when someone read about their own account", () => {
    const fake = answerWith(200, '{"ErrorCode":0}');
    return postmarkTransport.send(envelope).then(() => {
      expect(sentBody(fake).TrackOpens).toBe(false);
      expect(sentBody(fake).TrackLinks).toBe("None");
    });
  });

  it("omits ReplyTo entirely when there is none, rather than sending undefined", async () => {
    const fake = answerWith(200, '{"ErrorCode":0}');
    const withoutReply = { ...envelope, replyTo: undefined };
    await postmarkTransport.send(withoutReply);
    expect("ReplyTo" in sentBody(fake)).toBe(false);
  });

  it("names the stream explicitly, so a reset cannot be reclassified as a broadcast", async () => {
    env.stream = "transactional";
    const fake = answerWith(200, '{"ErrorCode":0}');
    await postmarkTransport.send(envelope);
    expect(sentBody(fake).MessageStream).toBe("transactional");
    env.stream = "outbound";
  });

  it("raises with Postmark's own words when it refuses", async () => {
    // Verbatim from Postmark's live API on 2026-12-18, using their documented POSTMARK_API_TEST
    // token — not a plausible envelope invented here. A real `From: not-an-address` answered
    // exactly this, and a bad token answered {"ErrorCode":10,"Message":"Request does not contain
    // a valid Server token."} with HTTP 401.
    answerWith(422, '{"ErrorCode":300,"Message":"Invalid \'From\' address: \'not-an-address\'."}');
    const error = await failure(postmarkTransport.send(envelope));
    expect(error.message).toMatch(/Postmark refused the message \(HTTP 422\)/);
    expect(error.message).toContain("Invalid 'From' address");
    expect(error.message).toContain("300");
  });

  it("reports a rejected token rather than treating it as a transient blip", async () => {
    answerWith(401, '{"ErrorCode":10,"Message":"Request does not contain a valid Server token."}');
    const error = await failure(postmarkTransport.send(envelope));
    expect(error.message).toMatch(/HTTP 401.*valid Server token.*10/);
  });

  it("raises on a non-zero ErrorCode inside a 200, instead of trusting the status alone", async () => {
    // Not documented for this endpoint, which is exactly why it is handled: the alternative is a
    // reported failure becoming a silent one, and silence is what this layer exists to prevent.
    answerWith(200, JSON.stringify({ ErrorCode: 300, Message: "Zero recipients specified" }));
    await expect(postmarkTransport.send(envelope)).rejects.toThrow(/accepted the request but reported an error/);
  });

  it("accepts any 2xx, not only the documented 200", async () => {
    answerWith(201, '{"ErrorCode":0}');
    await expect(postmarkTransport.send(envelope)).resolves.toBeUndefined();
  });
});

describe("Resend", () => {
  it("sends the fields Resend's API names, in its snake_case", async () => {
    const fake = answerWith(200, JSON.stringify({ id: "49a3999c" }));
    await resendTransport.send(envelope);

    expect(fake.mock.calls[0][0]).toBe("https://api.resend.com/emails");
    expect(sentHeaders(fake).authorization).toBe("Bearer test-key");

    const body = sentBody(fake);
    expect(body.from).toBe("noreply@continuum.test");
    expect(body.to).toBe("alex@example.test");
    expect(body.subject).toBe("Your invite");
    expect(body.text).toBe(envelope.text);
    expect(body.html).toBe(envelope.html);
    // `reply_to`, not `replyTo` — the one field Resend's published reference does not render a
    // name for. See the note in providers.ts: this is the spelling their own template-precedence
    // note uses and it matches the rest of their API, but it is unconfirmed until a real send.
    expect(body.reply_to).toBe("lead@example.test");
  });

  it("raises with Resend's own words when it refuses", async () => {
    // Resend's documentation lists error `type`s and statuses but never shows the JSON envelope,
    // so this shape was read off their live API on 2026-12-18 rather than guessed: an invalid key
    // answered exactly {"message":...,"name":...,"statusCode":401}. `reason()` reads `message`
    // and `name`, which is why a lowercase envelope and Postmark's capitalised one both work.
    answerWith(401, '{"message":"API key is invalid","name":"validation_error","statusCode":401}');
    const error = await failure(resendTransport.send(envelope));
    expect(error.message).toMatch(/Resend refused the message \(HTTP 401\)/);
    expect(error.message).toContain("API key is invalid");
    expect(error.message).toContain("validation_error");
  });

  it("raises on an unverified sending domain, the failure B6.1's DNS half exists to prevent", async () => {
    answerWith(
      403,
      '{"message":"The continuum.test domain is not verified.","name":"validation_error","statusCode":403}',
    );
    const error = await failure(resendTransport.send(envelope));
    expect(error.message).toMatch(/HTTP 403.*domain is not verified/);
  });

  it("reports a rate limit as a failure rather than a success", async () => {
    answerWith(429, JSON.stringify({ name: "rate_limit_exceeded", message: "Too many requests." }));
    await expect(resendTransport.send(envelope)).rejects.toThrow(/HTTP 429.*Too many requests/);
  });
});

describe("when the answer is not what either provider documents", () => {
  it("survives an HTML error page instead of JSON", async () => {
    // A provider having a bad day answers 502 with HTML. Calling response.json() on that throws
    // a parse error that says nothing at all about what went wrong.
    answerWith(502, "<html><head><title>502 Bad Gateway</title></head><body>nginx</body></html>");
    await expect(postmarkTransport.send(envelope)).rejects.toThrow(/HTTP 502.*502 Bad Gateway/);
  });

  it("truncates a long error body, since it lands in a log next to a recipient's address", async () => {
    answerWith(500, "x".repeat(5_000));
    const error = await failure(resendTransport.send(envelope));
    expect(error.message.length).toBeLessThan(400);
    expect(error.message).toMatch(/HTTP 500/);
  });

  it("says something useful when the body is empty", async () => {
    answerWith(503, "");
    await expect(resendTransport.send(envelope)).rejects.toThrow(/HTTP 503.*no detail/);
  });
});

describe("what a failure must never leak", () => {
  it("keeps the message body and its link out of the error", async () => {
    // The callers log these errors (services/users.ts, services/leads.ts). An invite link in a
    // log file is a live credential, so the error carries the provider's words and nothing of
    // ours — this is the assertion that stops a well-meaning "include the payload for debugging".
    answerWith(422, JSON.stringify({ ErrorCode: 300, Message: "Invalid email address" }));
    const error = await failure(postmarkTransport.send(envelope));
    expect(error.message).not.toContain("secret-token");
    expect(error.message).not.toContain(envelope.text);
  });
});

describe("an incomplete configuration", () => {
  it("refuses before sending anything when MAIL_API_KEY is missing", async () => {
    env.key = undefined;
    const fake = answerWith(200, "{}");
    await expect(resendTransport.send(envelope)).rejects.toThrow(/MAIL_TRANSPORT=resend needs MAIL_API_KEY/);
    // The point of checking first: no request is made, so no half-configured deployment sends
    // mail with no authentication and gets a confusing 401 back.
    expect(fake).not.toHaveBeenCalled();
  });

  it("names the provider that needs the key, not just the key", async () => {
    env.key = undefined;
    answerWith(200, "{}");
    await expect(postmarkTransport.send(envelope)).rejects.toThrow(/MAIL_TRANSPORT=postmark/);
  });

  it("refuses when there is no address to send from", async () => {
    env.from = undefined;
    const fake = answerWith(200, "{}");
    await expect(postmarkTransport.send(envelope)).rejects.toThrow(/MAIL_FROM is not set/);
    expect(fake).not.toHaveBeenCalled();
  });
});
