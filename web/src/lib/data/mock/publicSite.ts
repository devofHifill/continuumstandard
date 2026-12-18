import { cleanDemoRequest, demoRequestProblems, LEAD_DUPLICATE_WINDOW_MS } from "../../leads";
import { ServiceError, type DemoRequestInput } from "../service";
import { delay, newId, simulateNetwork } from "./helpers";
import { getDb, updateDb } from "./store";

/**
 * Mock public-website endpoint (F6): the "Request a Demo" form.
 *
 * Public, so it re-validates everything (the form's own checks can be bypassed) and caps
 * field lengths. A real endpoint also needs rate limiting / bot protection server-side;
 * the site already has a honeypot field for simple bots.
 */
export async function submitDemoRequest(input: DemoRequestInput) {
  simulateNetwork();
  // The rules moved to `lib/leads.ts` in B6.3 so the API applies exactly these (BD12). The mock
  // reports the first problem because that is what the form shows; the server reports them all.
  const lead = cleanDemoRequest(input);
  const [problem] = demoRequestProblems(lead);
  if (problem) throw new ServiceError("VALIDATION", problem);

  const now = new Date().toISOString();
  // Same person resubmitting within a minute (double-click, retry) → keep one request.
  const duplicate = getDb().leads.some(
    (l) => l.email === lead.email && Date.now() - new Date(l.createdAt).getTime() < LEAD_DUPLICATE_WINDOW_MS,
  );
  if (duplicate) return delay(undefined);

  updateDb((d) => {
    d.leads.push({ id: newId("lead"), ...lead, createdAt: now });
    d.activity.push({
      id: newId("act"),
      type: "LEAD_RECEIVED",
      actorId: null,
      facilityId: null,
      message: `Demo request from ${lead.name} (${lead.organization})`,
      createdAt: now,
    });
  });
  return delay(undefined);
}
