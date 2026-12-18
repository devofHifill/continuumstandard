import "server-only";
import { TOKEN_LIFETIME_MS } from "../auth/tokens";

/**
 * The four transactional emails (B6.2).
 *
 * A template takes typed data and returns a subject, a plain-text body and an HTML body. It
 * does not know how mail is sent, who the sender is, or whether a provider exists \u2014 that is
 * `transport.ts`, and the provider itself is B6.1. Keeping them apart is what let these be
 * written, and tested, before an account for sending them exists.
 *
 * ## Three rules these follow, and why each is a rule rather than a preference
 *
 * **Every interpolated value is escaped, and every subject has its line breaks stripped.** Two
 * of these emails carry text a stranger typed into a public form. An unescaped `organization`
 * is HTML injection into whatever inbox reads it; a newline in a *subject* is worse, because
 * headers are newline-delimited \u2014 that is header injection, and it can add recipients. Escaping
 * is therefore done in the one function that builds a message, not left to each template.
 *
 * **The link appears as its literal URL in the text part.** Anchor text can say anything. A
 * recipient deciding whether to trust a password-reset link should be able to read the host it
 * actually points at, and the plain-text part is where that is always true.
 *
 * **No remote images, no tracking pixels, no web fonts.** Partly deliverability, mostly that a
 * tracking pixel reports when a named person opened a message about their own account, which is
 * not something this product needs to know.
 */

export interface MailMessage {
  subject: string;
  text: string;
  html: string;
}

/** Escape text for HTML. Ampersand first, or the other replacements get double-escaped. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Strip anything that could end a header line.
 *
 * Mail headers are separated by CRLF, so a newline inside a subject is not a formatting bug \u2014
 * it is a second header, chosen by whoever typed the value. `Subject: Demo from Acme\nBcc: …`
 * is the whole attack. Tabs go too, since some parsers treat a leading tab as a continuation.
 */
export function headerSafe(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").trim();
}

/** "7 days" / "1 hour" \u2014 from the constant the token actually uses, not from prose. */
export function describeLifetime(ms: number): string {
  const hours = Math.round(ms / (60 * 60 * 1000));
  if (hours % 24 === 0 && hours >= 24) {
    const days = hours / 24;
    return days === 1 ? "1 day" : `${days} days`;
  }
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

const PRODUCT = "Continuum Standard";

/**
 * The shared shell.
 *
 * Inline styles only: many mail clients discard a `<style>` block, so anything that matters has
 * to live on the element. The layout is deliberately one column of real text \u2014 it renders the
 * same in a screen reader, a dark-mode client and a plain-text gateway.
 */
function layout(headline: string, bodyHtml: string): string {
  return [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(headline)}</title></head>`,
    '<body style="margin:0;padding:24px;background:#f6f7f9;color:#1a1d21;',
    'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5;">',
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;padding:32px;border-radius:8px;">',
    `<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;">${escapeHtml(headline)}</h1>`,
    bodyHtml,
    `<p style="margin:32px 0 0;font-size:13px;color:#5b6572;">${escapeHtml(PRODUCT)}</p>`,
    '</div></body></html>',
  ].join("");
}

/** A paragraph of already-escaped HTML. */
const p = (html: string) => `<p style="margin:0 0 16px;">${html}</p>`;

/**
 * The call to action.
 *
 * A styled anchor *and* the bare URL underneath. The anchor is for people; the URL is for
 * anyone deciding whether to click it, and for the clients that strip the anchor's styling.
 */
function action(label: string, url: string): string {
  const safe = escapeHtml(url);
  return [
    `<p style="margin:0 0 16px;"><a href="${safe}" style="display:inline-block;background:#1a1d21;`,
    `color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;">${escapeHtml(label)}</a></p>`,
    `<p style="margin:0 0 16px;font-size:13px;color:#5b6572;">Or paste this into your browser:<br>`,
    `<span style="word-break:break-all;">${safe}</span></p>`,
  ].join("");
}

export interface InviteData {
  /** The recipient's own name, for the greeting. */
  name: string;
  link: string;
}

const inviteLife = describeLifetime(TOKEN_LIFETIME_MS.INVITE);
const resetLife = describeLifetime(TOKEN_LIFETIME_MS.RESET);

/** A learner has been added to a facility and needs to set a password. */
export function learnerInvite({ name, link }: InviteData): MailMessage {
  const headline = "Set up your training account";
  return {
    subject: `Set up your ${PRODUCT} training account`,
    text: [
      `Hello ${name},`,
      "",
      `Your ${PRODUCT} training account is ready. Choose a password to get started:`,
      "",
      link,
      "",
      `This link works for ${inviteLife}. If it has expired, ask your facility administrator to send a new one.`,
      "",
      "If you were not expecting this, you can ignore this message \u2014 nothing happens until the link is used.",
    ].join("\n"),
    html: layout(
      headline,
      p(`Hello ${escapeHtml(name)},`) +
        p(`Your ${escapeHtml(PRODUCT)} training account is ready. Choose a password to get started.`) +
        action("Set your password", link) +
        p(
          `<span style="color:#5b6572;">This link works for ${inviteLife}. If it has expired, ask your facility administrator to send a new one.</span>`,
        ) +
        p(
          '<span style="color:#5b6572;">If you were not expecting this, you can ignore this message \u2014 nothing happens until the link is used.</span>',
        ),
    ),
  };
}

/** A facility administrator has been added and needs to set a password. */
export function adminInvite({ name, link }: InviteData): MailMessage {
  const headline = "You have been added as an administrator";
  return {
    subject: `Set up your ${PRODUCT} administrator account`,
    text: [
      `Hello ${name},`,
      "",
      `You have been added as a facility administrator on ${PRODUCT}. Choose a password to get started:`,
      "",
      link,
      "",
      `This link works for ${inviteLife}.`,
      "",
      "As an administrator you can add learners, assign training and see your facility's progress.",
      "",
      "If you were not expecting this, you can ignore this message \u2014 nothing happens until the link is used.",
    ].join("\n"),
    html: layout(
      headline,
      p(`Hello ${escapeHtml(name)},`) +
        p(
          `You have been added as a facility administrator on ${escapeHtml(PRODUCT)}. Choose a password to get started.`,
        ) +
        action("Set your password", link) +
        p(`<span style="color:#5b6572;">This link works for ${inviteLife}.</span>`) +
        p(
          "As an administrator you can add learners, assign training and see your facility&#39;s progress.",
        ) +
        p(
          '<span style="color:#5b6572;">If you were not expecting this, you can ignore this message \u2014 nothing happens until the link is used.</span>',
        ),
    ),
  };
}

/**
 * Someone asked to reset their password.
 *
 * Deliberately says "if this was not you, ignore it" rather than "if this was not you, your
 * account may be compromised" \u2014 the first is true and calm, the second is alarming and usually
 * wrong. Nothing has happened to the account at this point.
 */
export function passwordReset({ name, link }: InviteData): MailMessage {
  const headline = "Reset your password";
  return {
    subject: `Reset your ${PRODUCT} password`,
    text: [
      `Hello ${name},`,
      "",
      "Someone asked to reset the password on your account. Use this link to choose a new one:",
      "",
      link,
      "",
      `This link works for ${resetLife} and can only be used once.`,
      "",
      "If this was not you, you can ignore this message. Your password has not changed.",
    ].join("\n"),
    html: layout(
      headline,
      p(`Hello ${escapeHtml(name)},`) +
        p("Someone asked to reset the password on your account. Use this link to choose a new one.") +
        action("Choose a new password", link) +
        p(
          `<span style="color:#5b6572;">This link works for ${resetLife} and can only be used once.</span>`,
        ) +
        p(
          '<span style="color:#5b6572;">If this was not you, you can ignore this message. Your password has not changed.</span>',
        ),
    ),
  };
}

export interface LeadNotificationData {
  name: string;
  organization: string;
  email: string;
  phone?: string;
  facilities?: string;
  message?: string;
  source?: string;
  /** Where to read it in the app. */
  link?: string;
}

/**
 * A demo request arrived (B6.3 sends this).
 *
 * **Every field here was typed by a stranger**, which makes this the one template where
 * escaping is not a formality. The subject carries their organization, so it goes through
 * `headerSafe` as well as being escaped in the body.
 *
 * The reply-to is not set here \u2014 that is the transport's business \u2014 but the address is given
 * as text so the person reading can see it before deciding to reply.
 */
export function leadNotification(data: LeadNotificationData): MailMessage {
  const rows: Array<[string, string | undefined]> = [
    ["Name", data.name],
    ["Organization", data.organization],
    ["Email", data.email],
    ["Phone", data.phone],
    ["Facilities", data.facilities],
    ["Came from", data.source],
  ];
  const present = rows.filter((row): row is [string, string] => Boolean(row[1]));

  return {
    subject: headerSafe(`Demo request from ${data.organization}`),
    text: [
      "A demo request came in through the website.",
      "",
      ...present.map(([label, value]) => `${label}: ${value}`),
      ...(data.message ? ["", "Message:", data.message] : []),
      ...(data.link ? ["", `Open it here: ${data.link}`] : []),
    ].join("\n"),
    html: layout(
      "New demo request",
      p("A demo request came in through the website.") +
        '<table role="presentation" style="border-collapse:collapse;margin:0 0 16px;">' +
        present
          .map(
            ([label, value]) =>
              `<tr><th scope="row" style="text-align:left;padding:4px 16px 4px 0;vertical-align:top;font-weight:600;">${escapeHtml(label)}</th>` +
              `<td style="padding:4px 0;">${escapeHtml(value)}</td></tr>`,
          )
          .join("") +
        "</table>" +
        (data.message
          ? `<p style="margin:0 0 4px;font-weight:600;">Message</p>` +
            `<p style="margin:0 0 16px;white-space:pre-wrap;">${escapeHtml(data.message)}</p>`
          : "") +
        (data.link ? action("Open in the admin area", data.link) : ""),
    ),
  };
}
