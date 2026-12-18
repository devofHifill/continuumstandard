import { describe, expect, it, vi } from "vitest";

/**
 * The transport's refusals (B6.2).
 *
 * These are the behaviours that stop a missing mail provider from looking like a working one,
 * so they are worth a test each. The environment is mocked rather than mutated \u2014 see the note
 * in `media/playable.test.ts` for why.
 */

const env = vi.hoisted(() => ({ appEnv: "local", transport: "log", from: "noreply@continuum.test" as string | undefined }));

vi.mock("../env", () => ({
  serverEnv: () => ({ APP_ENV: env.appEnv }),
  mailEnv: () => ({ MAIL_TRANSPORT: env.transport, MAIL_FROM: env.from, MAIL_LEADS_TO: undefined }),
}));

const { sendMail, logTransport, noTransport, transport } = await import("./transport");

const message = { to: "alex@example.test", subject: "Hello", text: "Hello", html: "<p>Hello</p>" };

describe("choosing a transport", () => {
  it("uses what the environment names", () => {
    env.transport = "log";
    expect(transport()).toBe(logTransport);
    env.transport = "none";
    expect(transport()).toBe(noTransport);
  });

  it("defaults to refusing, since an unconfigured deployment is unconfigured", async () => {
    // Checked against the schema rather than asserted here: the default is `none`, so a server
    // that nobody has set up does not quietly swallow invitations.
    const { mailEnvSchema } = await import("../env.schema");
    expect(mailEnvSchema.parse({}).MAIL_TRANSPORT).toBe("none");
  });
});

describe("the log transport", () => {
  it("writes the message when running locally", async () => {
    env.appEnv = "local";
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await logTransport.send(message);
    expect(log).toHaveBeenCalled();
    expect(log.mock.calls[0][0]).toContain("alex@example.test");
    log.mockRestore();
  });

  it("refuses everywhere else, which is why it is a transport and not a console.log", async () => {
    // An invite link in a deployed log is a live credential, in a place read by more people and
    // kept for longer than whoever wrote the line expected. The guard has to live somewhere it
    // cannot be forgotten at a call site.
    for (const appEnv of ["preview", "staging", "production"]) {
      env.appEnv = appEnv;
      await expect(logTransport.send(message)).rejects.toThrow(/refuses to run outside local/);
    }
    env.appEnv = "local";
  });
});

describe("no transport at all", () => {
  it("raises instead of dropping the message", async () => {
    await expect(noTransport.send(message)).rejects.toThrow(/No mail provider is configured/);
  });

  it("names what would fix it", async () => {
    await expect(noTransport.send(message)).rejects.toThrow(/B6\.1/);
  });
});

describe("sendMail", () => {
  it("refuses to send with no From address", async () => {
    // Inventing one would produce mail that fails SPF at the recipient: sent, accepted, binned.
    env.transport = "log";
    env.appEnv = "local";
    env.from = undefined;
    await expect(sendMail(message)).rejects.toThrow(/MAIL_FROM is not set/);
    env.from = "noreply@continuum.test";
  });

  it("strips header breaks from the subject and the recipient on the way out", async () => {
    env.transport = "log";
    env.appEnv = "local";
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await sendMail({ ...message, subject: "Hi\r\nBcc: attacker@example.test" });
    const written = String(log.mock.calls[0][0]);
    expect(written).not.toMatch(/subject: Hi\r?\nBcc/);
    expect(written).toContain("Hi Bcc: attacker@example.test");
    log.mockRestore();
  });

  it("does not need a From address when nothing is being sent anyway", async () => {
    // `none` already refuses; demanding MAIL_FROM first would hide the more useful message.
    env.transport = "none";
    env.from = undefined;
    await expect(sendMail(message)).rejects.toThrow(/No mail provider is configured/);
    env.from = "noreply@continuum.test";
    env.transport = "log";
  });
});

describe("choosing a provider (B6.1)", () => {
  it("routes each provider name to its own transport", async () => {
    // BD9 named a pair and chose neither, so both exist and this switch is the whole of picking
    // one. Nothing above this file knows which is live.
    const { postmarkTransport, resendTransport } = await import("./providers");
    env.transport = "postmark";
    expect(transport()).toBe(postmarkTransport);
    env.transport = "resend";
    expect(transport()).toBe(resendTransport);
    env.transport = "log";
  });
});

describe("what the environment schema will not allow", () => {
  it("refuses a provider with no API key, at start-up rather than at the first invite", async () => {
    const { mailEnvSchema } = await import("../env.schema");
    for (const t of ["postmark", "resend"]) {
      const result = mailEnvSchema.safeParse({ MAIL_TRANSPORT: t, MAIL_FROM: "a@b.test" });
      expect(result.success).toBe(false);
      expect(JSON.stringify(result.error?.issues)).toContain("MAIL_API_KEY");
    }
  });

  it("refuses a provider with no From address", async () => {
    const { mailEnvSchema } = await import("../env.schema");
    const result = mailEnvSchema.safeParse({ MAIL_TRANSPORT: "resend", MAIL_API_KEY: "re_x" });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("SPF and DKIM");
  });

  it("accepts a provider that is fully configured", async () => {
    const { mailEnvSchema } = await import("../env.schema");
    const result = mailEnvSchema.safeParse({
      MAIL_TRANSPORT: "postmark",
      MAIL_API_KEY: "token",
      MAIL_FROM: "noreply@thecontinuumstandard.com",
    });
    expect(result.success).toBe(true);
    expect(result.data?.MAIL_MESSAGE_STREAM).toBe("outbound");
  });

  it("still lets local development run with nothing configured at all", async () => {
    const { mailEnvSchema } = await import("../env.schema");
    // The key requirement applies to providers only: `log` and `none` must keep working on a
    // laptop, or every test and the client preview would need a mail account.
    expect(mailEnvSchema.safeParse({ MAIL_TRANSPORT: "log" }).success).toBe(true);
    expect(mailEnvSchema.safeParse({}).success).toBe(true);
  });
});
