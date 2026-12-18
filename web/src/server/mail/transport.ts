import "server-only";
import { mailEnv, serverEnv } from "../env";
import { headerSafe, type MailMessage } from "./templates";

/**
 * Sending the mail (B6.2's seam; the provider itself is B6.1).
 *
 * BD9 agreed "Postmark **or** Resend" \u2014 which is to say the provider is not chosen yet, and
 * B6.1 also needs DNS on the client's domain for SPF and DKIM. Neither is something this layer
 * can decide, so what exists here is the seam, with two honest implementations:
 *
 * - **log** \u2014 writes the message to the server log. Local development only.
 * - **none** \u2014 refuses, naming what is missing.
 *
 * Adding the real provider is one function satisfying `MailTransport`, selected by name below.
 * Nothing above this file changes when it arrives, which is the point of writing it this way
 * rather than calling an SDK from the places that need to send something.
 */

export interface Envelope extends MailMessage {
  to: string;
  /** Where a human reply should go \u2014 set for the lead notification, so a reply reaches them. */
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
 * The alternative \u2014 quietly dropping the message \u2014 would make "add a learner" look like it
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
