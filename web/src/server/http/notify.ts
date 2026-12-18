import "server-only";
import { adminInvite, learnerInvite, passwordReset, type MailMessage } from "../mail/templates";
import { sendMail } from "../mail/transport";
import type { Notification } from "../services/users";

/**
 * Turning a notification into an email (B6.2).
 *
 * Until now this logged the link in local development and did nothing anywhere else, which was
 * honest about there being no email. There is now a template for each kind and a transport to
 * hand it to; what is still missing is a provider (B6.1), and the transport says so rather than
 * pretending.
 *
 * ## Why a failure here does not fail the request
 *
 * Every caller has already committed its transaction: the learner exists, the invite token
 * exists, the activity line is written. If the mail cannot go out, undoing all of that would be
 * worse than not sending it \u2014 the administrator would see "something went wrong", with an
 * account that may or may not exist, and no way to tell.
 *
 * So a send failure is **logged as an error and swallowed**, and the product already has the
 * answer for it: "Resend invite" (B3.5) and "Send reset link" exist on every account screen. An
 * administrator who hears nothing arrived can press the button; nobody is stuck.
 *
 * The one thing this must never do is fail *silently* \u2014 hence the error log, which names the
 * kind and the recipient but **never the link**. A link in a log is a live credential.
 */

const templates = {
  "learner invite": learnerInvite,
  "admin invite": adminInvite,
  "password reset": passwordReset,
  "admin password reset": passwordReset,
} satisfies Record<string, (data: { name: string; link: string }) => MailMessage>;

export type NotificationKind = keyof typeof templates;

export async function deliverNotification(
  kind: NotificationKind,
  notification: Notification | null,
): Promise<void> {
  if (!notification) return;

  const message = templates[kind]({ name: notification.name, link: notification.link });
  try {
    await sendMail({ ...message, to: notification.to });
  } catch (error) {
    console.error(
      `[mail] could not send the ${kind} to ${notification.to}: ${error instanceof Error ? error.message : error}`,
    );
  }
}
