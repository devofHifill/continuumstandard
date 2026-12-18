import "server-only";
import { mailEnv } from "../env";
import type { MailTransport } from "./transport";

/**
 * The real mail providers (B6.1, decision BD9).
 *
 * BD9 agreed a category — "Postmark **or** Resend" — and never chose between them, because the
 * choice needs the client: it is their account, their billing and their domain. That left B6.1
 * blocked on a decision nobody was in a position to make, with four templates and a transport
 * seam already built and nothing able to use them.
 *
 * **So both are implemented.** Neither is picked here. `MAIL_TRANSPORT` names one, and the
 * client's answer becomes a one-line environment change rather than a development task on the
 * critical path. The cost is about forty lines that will eventually be deleted; the thing it
 * buys is that "we are waiting on the provider decision" stops meaning "we are waiting to write
 * code" and starts meaning only what it says.
 *
 * Both are plain HTTPS JSON APIs, so neither needs an SDK. That is a deliberate choice and not
 * laziness: an SDK for a single POST brings a dependency, its transitive tree and its own
 * release cadence into a codebase that sends four kinds of message, and it would hide exactly
 * the part worth seeing — what happens when the send fails.
 *
 * **What is still the client's, and cannot be done here:** the account itself, and the SPF and
 * DKIM records on `thecontinuumstandard.com`. Without those the mail sends and is then binned
 * by the recipient's server, which is worse than not sending at all, because it looks like it
 * worked. B6.1 is not done until those records exist and a real message has arrived.
 *
 * **How far this was actually verified, since "it compiles" is not verification.** Postmark
 * publishes a `POSTMARK_API_TEST` server token that validates a request and delivers nothing, so
 * the request this file builds was put to Postmark's real API and came back
 * `{"ErrorCode":0,"Message":"Test job accepted"}` — every field name accepted by the service
 * itself rather than by a reading of its documentation. Resend has no equivalent, so its field
 * names rest on their reference page alone. That asymmetry is recorded rather than averaged over:
 * if the client chooses Resend, the first real send is also the first proof.
 */

/**
 * How long to wait.
 *
 * Longer than Turnstile's five seconds, because the trade is the other way round. Turnstile sits
 * in front of a stranger's form submission and a slow answer delays a real enquiry; a send sits
 * behind work that has already been committed — the account exists, the token exists — and the
 * only thing waiting is one administrator's confirmation screen.
 */
const TIMEOUT_MS = 10_000;

/**
 * Deliberately **no retry**.
 *
 * A timeout does not tell you whether the message was sent. Postmark's single-send endpoint has
 * no idempotency key, so retrying a request that actually succeeded sends a second copy — and
 * for these four templates a second copy means a second live invite link or a duplicate password
 * reset, which is worse than a missing one. The product already has the remedy a human can use:
 * "Resend invite" has existed since B3.5, and a failed lead notification leaves the lead itself
 * safely stored and visible in the admin area.
 */

interface Attempt {
  status: number;
  /** The provider's own words, as far as they could be read. Never this application's content. */
  detail: string;
}

/**
 * Post the message and interpret the answer.
 *
 * **Any 2xx counts as sent.** Postmark documents 200 and Resend's docs do not state a success
 * code at all, so requiring an exact number would mean guessing at one provider's behaviour —
 * and a client that rejects a 201 as a failure would have the caller log an error about a message
 * that was delivered perfectly well.
 *
 * The body is read as text and only then parsed, because a provider having a bad day answers 502
 * with an HTML error page, and `response.json()` on that throws a parse error that says nothing
 * about what went wrong.
 */
async function post(url: string, headers: HeadersInit, body: unknown): Promise<Attempt> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  const text = await response.text();
  return { status: response.status, detail: text };
}

/**
 * Pull the human-readable reason out of whatever came back.
 *
 * The two providers disagree about the envelope, and **both shapes were read off the live APIs
 * rather than inferred from the documentation** (2026-12-18):
 *
 *     Postmark  {"ErrorCode":300,"Message":"Invalid 'From' address: 'not-an-address'."}
 *     Resend    {"message":"API key is invalid","name":"validation_error","statusCode":401}
 *
 * Capitalised in one, lowercase in the other, which is why this reads either. Postmark publishes
 * a `POSTMARK_API_TEST` token that validates without delivering, so that one could be checked
 * for free; Resend's was obtained by presenting an invalid key, since a rejected key needs no
 * account. Worth the two requests: Resend's own error reference lists statuses and `type` names
 * and never shows the envelope, so the field names here would otherwise have been a guess.
 *
 * The fallback to raw text is not decoration. A provider having a bad day answers 502 with an
 * HTML error page, and guessing wrong must degrade to "here is what the server said" rather than
 * to "undefined".
 *
 * It is truncated because an HTML error page is thousands of characters and this ends up in a
 * server log next to the recipient's address.
 */
function reason(detail: string): string {
  try {
    const parsed = JSON.parse(detail) as Record<string, unknown>;
    const message = parsed.Message ?? parsed.message ?? parsed.error;
    const code = parsed.ErrorCode ?? parsed.name ?? parsed.type;
    if (typeof message === "string") {
      return code === undefined ? message : `${message} (${String(code)})`;
    }
  } catch {
    // Not JSON. The raw text is still the most useful thing available.
  }
  return detail.trim().slice(0, 300) || "no detail";
}

/** The key, or a refusal that says which variable is missing. */
function apiKey(provider: string): string {
  const key = mailEnv().MAIL_API_KEY;
  if (!key) {
    throw new Error(
      `MAIL_TRANSPORT=${provider} needs MAIL_API_KEY, and it is not set. ` +
        `Nothing can be sent until it is.`,
    );
  }
  return key;
}

/**
 * Postmark.
 *
 * `MessageStream` is sent explicitly rather than left to default. Postmark separates
 * transactional streams from broadcast ones, and everything this application sends is
 * transactional — an invite, a reset, a notification about one enquiry. Naming the stream means
 * a server configured with a broadcast default cannot quietly reclassify a password reset as
 * marketing, which is how a reset ends up filtered as bulk mail.
 */
export const postmarkTransport: MailTransport = {
  name: "postmark",
  async send(envelope) {
    const attempt = await post(
      "https://api.postmarkapp.com/email",
      { "x-postmark-server-token": apiKey("postmark") },
      {
        From: from(),
        To: envelope.to,
        Subject: envelope.subject,
        TextBody: envelope.text,
        HtmlBody: envelope.html,
        ...(envelope.replyTo ? { ReplyTo: envelope.replyTo } : {}),
        MessageStream: mailEnv().MAIL_MESSAGE_STREAM,
        // No open or click tracking. A pixel would report when a named person read a message
        // about their own account, which is not something this product needs to know (B6.2).
        TrackOpens: false,
        TrackLinks: "None",
      },
    );

    if (attempt.status < 200 || attempt.status >= 300) {
      throw new Error(`Postmark refused the message (HTTP ${attempt.status}): ${reason(attempt.detail)}`);
    }

    // Postmark answers 200 with `ErrorCode: 0` on success. A non-zero code inside a 200 is not
    // documented for this endpoint, but trusting the status alone would turn a reported failure
    // into a silent one, and silence is the single thing this layer exists to prevent.
    const code = readErrorCode(attempt.detail);
    if (code !== 0 && code !== undefined) {
      throw new Error(`Postmark accepted the request but reported an error: ${reason(attempt.detail)}`);
    }
  },
};

function readErrorCode(detail: string): number | undefined {
  try {
    const parsed = JSON.parse(detail) as { ErrorCode?: unknown };
    return typeof parsed.ErrorCode === "number" ? parsed.ErrorCode : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Resend.
 *
 * **One field here is not certain**, and it is recorded rather than smoothed over. Resend's
 * reference page describes a reply-to field but the published field list renders without its
 * name; the only place the name appears in their own documentation is a note about template
 * precedence, which spells it `reply_to`. That is what is sent, and the rest of their API is
 * snake_case, so it is the likely spelling rather than a guess between equals. It cannot be
 * confirmed without an account, which is B6.1's blocked half.
 *
 * The consequence of being wrong is small and known: a lead notification whose Reply-To is
 * missing, so replying reaches the From address instead of the enquirer. Worth writing down
 * because it is the kind of detail that gets discovered months later by somebody wondering why
 * a reply went to the wrong place.
 */
export const resendTransport: MailTransport = {
  name: "resend",
  async send(envelope) {
    const attempt = await post(
      "https://api.resend.com/emails",
      { authorization: `Bearer ${apiKey("resend")}` },
      {
        from: from(),
        to: envelope.to,
        subject: envelope.subject,
        text: envelope.text,
        html: envelope.html,
        ...(envelope.replyTo ? { reply_to: envelope.replyTo } : {}),
      },
    );

    if (attempt.status < 200 || attempt.status >= 300) {
      throw new Error(`Resend refused the message (HTTP ${attempt.status}): ${reason(attempt.detail)}`);
    }
  },
};

/**
 * The From address.
 *
 * `sendMail` has already refused a configured provider with no `MAIL_FROM`, so this is the
 * belt-and-braces half: a provider used directly in a test would otherwise send `undefined` and
 * be rejected by the API with a message about an invalid sender, which is a long way round to
 * "the environment is incomplete".
 */
function from(): string {
  const value = mailEnv().MAIL_FROM;
  if (!value) throw new Error("MAIL_FROM is not set, so there is no address to send from.");
  return value;
}

/**
 * What a failure must never contain.
 *
 * Nothing in this file logs. Errors are thrown with the provider's status and its own words, and
 * the callers — `services/users.ts`, `services/leads.ts` — log the kind of message and the
 * recipient but **never the body or the link** (B6.2). An invite link in a log file is a live
 * credential, and a provider's own error text is the one thing from a failed send that is safe
 * to keep, because it describes the provider rather than the person.
 */
