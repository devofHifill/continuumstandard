import { clientIp } from "@/server/http/request";
import { json, readJson, route } from "@/server/http/route";
import { demoRequestSchema, parseOrThrow } from "@/server/http/schemas";
import { recordAttempt } from "@/server/repositories/rateLimit";
import { verifyTurnstile } from "@/server/security/turnstile";
import { submitDemoRequest } from "@/server/services/leads";

/**
 * `POST /api/v1/demo-requests` \u2014 `DataService.submitDemoRequest` (F6, B6.3, decision BD13).
 *
 * The only endpoint in the application that anyone at all may call, which is why three defences
 * sit in front of it rather than one. They are ordered by cost, cheapest first: a bot should be
 * turned away before it reaches the database, and certainly before it reaches Cloudflare.
 *
 *   1. honeypot    \u2014 free, catches form-filling bots
 *   2. rate limit  \u2014 one row in Postgres, caps the volume from any address or IP
 *   3. Turnstile   \u2014 a network call to Cloudflare, so it goes last
 *
 * ## Why a rejected request still answers 200
 *
 * A honeypot that announces itself has stopped working: the author of the next bot reads the
 * error, removes the field and tries again. The same goes for the rate limit \u2014 a 429 tells a
 * script precisely when to resume. So all three refusals look exactly like success, and the
 * only difference is that no row is written.
 *
 * This costs something real, and it is the right trade here but not everywhere: a person who is
 * genuinely rate-limited believes their enquiry was sent when it was not. It is acceptable
 * because the limit is five an hour \u2014 nobody fills in a contact form six times by accident \u2014 and
 * because the alternative is handing the spammers a progress bar. **Validation errors, by
 * contrast, are reported honestly**, since those are the mistakes real people make.
 */
export const POST = route(async (request) => {
  const body = await readJson(request, (value) => parseOrThrow(demoRequestSchema, value));

  // Looks like a submission, writes nothing. See above for why this is not a 400.
  const received = json({ ok: true }, 202);
  if (body.website) return received;

  const ip = clientIp(request);
  const email = (body.email ?? "").trim().toLowerCase();
  // Both buckets, as the password-reset endpoint does: per address so one person cannot flood,
  // per IP so one host cannot work through a list of addresses.
  const byEmail = email ? await recordAttempt("demoRequest", email) : { allowed: true };
  const byIp = await recordAttempt("demoRequest", ip);
  if (!byEmail.allowed || !byIp.allowed) return received;

  const turnstile = await verifyTurnstile(body["cf-turnstile-response"], ip);
  if (!turnstile.ok) {
    console.warn(`[turnstile] refused a demo request from ${ip}: ${turnstile.reason}`);
    return received;
  }

  // Only now does anything get written. A validation error from here *is* reported \u2014 those are
  // the mistakes people make, and silence would leave somebody staring at a form that swallowed
  // their enquiry.
  await submitDemoRequest(body);
  return json({ ok: true }, 202);
});
