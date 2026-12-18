import { describe, expect, it } from "vitest";
import { TOKEN_LIFETIME_MS } from "../auth/tokens";
import {
  adminInvite,
  describeLifetime,
  escapeHtml,
  headerSafe,
  leadNotification,
  learnerInvite,
  passwordReset,
} from "./templates";

const LINK = "https://continuum.test/set-password?token=abc123";

describe("escaping, which is the whole job of two of these templates", () => {
  it("escapes the five characters that matter, ampersand first", () => {
    expect(escapeHtml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
  });

  it("does not double-escape an entity it just wrote", () => {
    // Replacing `<` before `&` would turn "<" into "&amp;lt;" and show the markup to the reader.
    expect(escapeHtml("<")).toBe("&lt;");
  });
});

describe("header safety", () => {
  it("removes anything that could start a new header line", () => {
    // Mail headers are CRLF-separated, so a newline in a subject is a second header chosen by
    // whoever typed the value. `Subject: … \nBcc: someone` is the entire attack.
    expect(headerSafe("Demo\r\nBcc: attacker@example.test")).toBe("Demo Bcc: attacker@example.test");
    expect(headerSafe("a\tb")).toBe("a b");
  });
});

describe("how long a link lasts is read from the token, not written in prose", () => {
  it("describes the real constants", () => {
    expect(describeLifetime(TOKEN_LIFETIME_MS.INVITE)).toBe("7 days");
    expect(describeLifetime(TOKEN_LIFETIME_MS.RESET)).toBe("1 hour");
  });

  it("gets singulars right", () => {
    expect(describeLifetime(24 * 60 * 60 * 1000)).toBe("1 day");
    expect(describeLifetime(2 * 60 * 60 * 1000)).toBe("2 hours");
  });

  it("would change with the token's lifetime, which is the point", () => {
    // If somebody shortens the invite window, the email says so without anyone remembering to
    // edit it. A hard-coded "7 days" is a lie waiting for a configuration change.
    expect(learnerInvite({ name: "Alex", link: LINK }).text).toContain(
      describeLifetime(TOKEN_LIFETIME_MS.INVITE),
    );
    expect(passwordReset({ name: "Alex", link: LINK }).text).toContain(
      describeLifetime(TOKEN_LIFETIME_MS.RESET),
    );
  });
});

describe.each([
  ["learner invite", learnerInvite],
  ["admin invite", adminInvite],
  ["password reset", passwordReset],
])("%s", (_name, build) => {
  const message = build({ name: 'Alex <script>alert(1)</script>', link: LINK });

  it("escapes the recipient's name in the HTML part", () => {
    expect(message.html).not.toContain("<script>");
    expect(message.html).toContain("&lt;script&gt;");
  });

  it("shows the link as a literal URL in the text part", () => {
    // Anchor text can say anything. Somebody deciding whether to trust a link about their own
    // password should be able to read the host it really points at.
    expect(message.text).toContain(LINK);
  });

  it("has a subject with no line breaks", () => {
    expect(message.subject).toBe(headerSafe(message.subject));
  });

  it("carries no remote images or tracking pixels", () => {
    // A pixel would report when a named person opened a message about their own account.
    expect(message.html).not.toMatch(/<img/i);
    expect(message.html).not.toMatch(/background-image/i);
  });

  it("says what to do if it was not expected", () => {
    expect(message.text.toLowerCase()).toMatch(/ignore this message|not expecting/);
  });
});

describe("the lead notification, where every field was typed by a stranger", () => {
  const hostile = {
    name: "Jo <img src=x onerror=alert(1)>",
    organization: "Acme\r\nBcc: attacker@example.test",
    email: "jo@acme.test",
    message: "Interested\n<script>alert(1)</script>",
    source: "homepage",
  };
  const message = leadNotification(hostile);

  it("strips header injection out of the subject", () => {
    expect(message.subject).not.toMatch(/[\r\n]/);
    expect(message.subject).toBe("Demo request from Acme Bcc: attacker@example.test");
  });

  it("escapes the submitted markup everywhere in the HTML", () => {
    expect(message.html).not.toMatch(/<img|<script/i);
    expect(message.html).toContain("&lt;img");
    expect(message.html).toContain("&lt;script&gt;");
  });

  it("keeps the message's own line breaks readable without using markup to do it", () => {
    // `white-space: pre-wrap` renders the newlines; turning them into <br> would mean building
    // HTML from the submitted string, which is how escaping gets quietly undone.
    expect(message.html).toContain("white-space:pre-wrap");
    expect(message.text).toContain("Interested\n<script>alert(1)</script>");
  });

  it("leaves out fields the sender did not fill in", () => {
    const sparse = leadNotification({ name: "Jo", organization: "Acme", email: "jo@acme.test" });
    expect(sparse.text).not.toContain("Phone:");
    expect(sparse.text).not.toContain("Facilities:");
    expect(sparse.text).toContain("Organization: Acme");
  });

  it("includes the fields that were filled in", () => {
    const full = leadNotification({
      name: "Jo",
      organization: "Acme",
      email: "jo@acme.test",
      phone: "555-0100",
      facilities: "2\u20135",
      source: "contact",
    });
    for (const expected of ["Phone: 555-0100", "Facilities: 2\u20135", "Came from: contact"]) {
      expect(full.text).toContain(expected);
    }
  });
});
