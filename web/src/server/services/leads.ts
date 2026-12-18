import "server-only";
import { cleanDemoRequest, demoRequestProblems } from "@/lib/leads";
import { ServiceError, type DemoRequestInput } from "@/lib/data/service";
import { withoutIdentity } from "../db/context";
import { mailEnv, serverEnv } from "../env";
import { leadNotification } from "../mail/templates";
import { sendMail } from "../mail/transport";
import * as activity from "../repositories/activity";
import * as leads from "../repositories/leads";

/**
 * Demo requests from the public website (B6.3, decision BD13).
 *
 * The only service in the application with **no caller**. Everything else starts from a
 * `RequestContext`; this starts from a stranger, which changes three things:
 *
 * 1. Every rule is re-applied here. The form's own validation is a courtesy to the person
 *    filling it in, not a constraint on what arrives \u2014 a public endpoint is reachable by
 *    anything that can open a socket. The rules come from `lib/leads.ts`, so the sentence an
 *    author reads is the same one the form shows (BD12).
 * 2. The transaction has no identity (`withoutIdentity`). The policies from B1.3 already permit
 *    precisely this much: write a lead, write a platform-wide activity row, read nothing.
 * 3. Nothing is read back. Not a restriction being worked around \u2014 the caller has no business
 *    reading the leads table, and the response says only that the enquiry was received.
 */

/**
 * File an enquiry.
 *
 * Returns nothing, exactly as the mock does. **Whether the lead was new is deliberately not
 * reported:** a response that distinguished "filed" from "you already wrote in this minute"
 * would tell an anonymous caller something about what the table holds, and the person filling
 * in a form does not benefit from learning they double-clicked.
 */
export async function submitDemoRequest(input: Partial<DemoRequestInput>): Promise<void> {
  const lead = cleanDemoRequest(input);
  const problems = demoRequestProblems(lead);
  if (problems.length) throw new ServiceError("VALIDATION", problems.join(" "));

  const now = new Date();
  const written = await withoutIdentity(async (tx) => {
    const result = await leads.insertLead(tx, lead, now);

    // Only if it is actually new. A double-click should not add a second line to the feed, and
    // it should not send the team a second email — which is the real reason the repository
    // reports whether it created anything, even though the caller is never told.
    if (result.created) {
      // In the same transaction as the lead itself (B3.7): an enquiry that is recorded but
      // never announced, or announced but never recorded, are both worse than neither.
      await activity.recordEvent(tx, {
        type: "LEAD_RECEIVED",
        actorId: null,
        facilityId: null,
        message: `Demo request from ${lead.name} (${lead.organization})`,
      });
    }
    return result;
  });

  if (written.created) await notifyTeam(lead, written.id);
}

/**
 * Tell whoever handles enquiries.
 *
 * **After** the transaction, and failures are swallowed with a log \u2014 the same reasoning as
 * invites (B6.2): the enquiry is already safely recorded and visible in the admin area, so
 * failing the request would tell a prospective client the form is broken when it worked.
 *
 * `replyTo` is set to the enquirer, so hitting reply reaches them. The address itself is never
 * trusted as a header: `sendMail` strips anything that could end a header line.
 */
async function notifyTeam(lead: ReturnType<typeof cleanDemoRequest>, id: string): Promise<void> {
  const recipients = mailEnv().MAIL_LEADS_TO;
  if (!recipients) return;

  const message = leadNotification({
    ...lead,
    link: `${serverEnv().SITE_BASE_URL}/admin/leads#${id}`,
  });

  for (const to of recipients.split(",").map((value) => value.trim()).filter(Boolean)) {
    try {
      await sendMail({ ...message, to, replyTo: lead.email });
    } catch (error) {
      console.error(
        `[mail] could not send the demo-request notification to ${to}: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
}
