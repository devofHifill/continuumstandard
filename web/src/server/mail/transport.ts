import "server-only";
import { mailEnv, serverEnv } from "../env";
import { headerSafe, type MailMessage } from "./templates";
import { postmarkTransport, resendTransport } from "./providers";

/**
 * Sending the mail (B6.2's seam; the provider itself is B6.1).
 *
 * BD9 agreed "Postmark **or** Resend" — which is to say the provider is not chosen yet, and
 * B6.1 also needs DNS on the client's domain for SPF and DKIM. Neither is something this layer
 * can decide, so what exists here is the seam, with four implementations:
 *
 * - **log**      — writes the message to the server log. Local development only.
 * - **none**     — refuses, naming what is missing.
 * - **postmark** — real delivery (B6.1, `./providers`).
 * - **resend**   — real delivery (B6.1, `./providers`).
 *
 * **Both providers exist and this file still chooses neither**, which is what the seam was for.
 * `MAIL_TRANSPORT` names one; nothing above this file knows which, and the client's answer is an
 * environment change rather than a development task. Writing it this way rather than calling an
 * SDK from each place that sends something is what made that possible: adding the real
 * providers touched this switch and one new file, and no caller at all.
 */

export interface Envelope extends MailMessage {
  to: string;
  /** Where a human reply should go — set for the lead notification, so a reply reaches them. */
  replyTo?: string;
}

export interface MailTransport {
  readonly name: string;
  send(envelope: Envelope): Promise<void>;
}

/**
 * Development delivery: the message goes to the log, as invite links have since B2.
 *
 * **Refuses to run outside local**, and that refusal is the whole reason this is a transport
 * rather than a console.log at each call site. An invite link in a deployed log is a live
 * credential, sitting somewhere that is read by more people and kept for longer than whoever
 * wrote the line expected. The guard belongs where it cannot be forgotten.
 */
export const logTransport: MailTransport = {
  name: "log",
  async send(envelope) {
    if (serverEnv().APP_ENV !== "local") {
      throw new Error(
        'The "log" mail transport refuses to run outside local development: it would write ' +
          "sign-in links to a deployed log file. Configure a mail provider (B6.1) instead.",
      );
    }
    console.log(
      ["", "\u2500\u2500 mail \u2500\u2500", `to:      ${envelope.to}`, `subject: ${envelope.subject}`, "", envelope.text, "\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500", ""].join("\n"),
    );
  },
};

/**
 * No delivery at all, loudly.
 *
 * The alternative — quietly dropping the message — would make "add a learner" look like it
 * worked while that learner waited for an email that was never attempted. A caller that can
 * carry on without delivery catches this; one that cannot, does not.
 */
export const noTransport: MailTransport = {
  name: "none",
  async send() {
    throw new Error(
      "No mail provider is configured (MAIL_TRANSPORT=none). Invites, password resets and lead " +
        "notifications cannot be delivered until B6.1 sets one up.",
    );
  },
};

/** Which transport this deployment uses. */
export function transport(): MailTransport {
  switch (mailEnv().MAIL_TRANSPORT) {
    case "log":
      return logTransport;
    case "none":
      return noTransport;
    case "postmark":
      return postmarkTransport;
    case "resend":
      return resendTransport;
  }
}

/**
 * Send one message.
 *
 * The sender address is checked here rather than in a template: a template is about words, and
 * "who this is from" is a property of the deployment. Without `MAIL_FROM` there is nothing to
 * put in the From header, and inventing one would produce mail that fails SPF at the recipient.
 */
export async function sendMail(envelope: Envelope): Promise<void> {
  const from = mailEnv().MAIL_FROM;
  const active = transport();
  if (active !== noTransport && !from) {
    throw new Error(
      "MAIL_FROM is not set, so there is no address to send from. It must be on a domain whose " +
        "SPF and DKIM records name the provider (B6.1).",
    );
  }
  await active.send({ ...envelope, subject: headerSafe(envelope.subject), to: headerSafe(envelope.to) });
}
