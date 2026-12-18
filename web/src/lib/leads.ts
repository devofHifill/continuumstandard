import type { DemoRequestInput } from "./data/service";

/**
 * The rules for a demo request (F6, B6.3).
 *
 * These lived inside the mock, which was fine while the mock was the only implementation. The
 * server now has to apply exactly the same ones, and the lesson from B4.1 is that "exactly the
 * same" does not survive being written twice: an author should read one sentence whether the
 * check came from the browser, the mock or the API. So the rules moved here, to `lib/`, where
 * both import them (BD12).
 *
 * Everything is re-checked server-side regardless of what the form did. The form's own
 * validation is a courtesy to people filling it in, not a constraint on what arrives \u2014 a public
 * endpoint is reachable by anything that can open a socket.
 */

/** Field caps. Generous for humans, finite for anyone pasting a novel into a text box. */
export const LEAD_LIMITS = {
  name: 120,
  organization: 160,
  email: 200,
  phone: 40,
  facilities: 20,
  message: 2000,
  source: 40,
} as const;

/**
 * Same person, same minute, counted once.
 *
 * A double-click or a retry on a slow connection should not produce two identical enquiries for
 * somebody to work through. Deliberately short: a genuine second enquiry an hour later is a
 * different enquiry, and silently discarding it would lose a real lead.
 */
export const LEAD_DUPLICATE_WINDOW_MS = 60_000;

/**
 * Good enough for a contact form, on purpose.
 *
 * Fully validating an address against the RFC is both impossible and pointless here: the only
 * real test is whether mail arrives. This catches the typos and the obvious nonsense; anything
 * subtler is caught by the reply never arriving.
 */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const clip = (value: string | undefined, max: number) => (value ?? "").trim().slice(0, max);

export interface CleanLead {
  name: string;
  organization: string;
  email: string;
  phone?: string;
  facilities?: string;
  message?: string;
  source: string;
}

/**
 * Trim, cap and normalise, without judging it yet.
 *
 * Takes a **partial** input because the API's caller is a stranger who may send any subset of
 * the fields, or none. A missing name and an empty name are the same mistake and deserve the
 * same sentence — "Enter your name." — rather than one of them becoming a shape error from Zod
 * about a field that is absent.
 */
export function cleanDemoRequest(input: Partial<DemoRequestInput>): CleanLead {
  return {
    name: clip(input.name, LEAD_LIMITS.name),
    organization: clip(input.organization, LEAD_LIMITS.organization),
    email: clip(input.email, LEAD_LIMITS.email).toLowerCase(),
    phone: clip(input.phone, LEAD_LIMITS.phone) || undefined,
    facilities: clip(input.facilities, LEAD_LIMITS.facilities) || undefined,
    message: clip(input.message, LEAD_LIMITS.message) || undefined,
    source: clip(input.source, LEAD_LIMITS.source) || "website",
  };
}

/**
 * What is wrong with it, in the words the person filling in the form should read.
 *
 * Three required fields and nothing more. Every extra required field on a contact form costs
 * enquiries, and a phone number we do not need is a reason for somebody to close the tab.
 */
export function demoRequestProblems(lead: CleanLead): string[] {
  const problems: string[] = [];
  if (lead.name.length < 2) problems.push("Enter your name.");
  if (lead.organization.length < 2) problems.push("Enter your facility or organization.");
  if (!EMAIL.test(lead.email)) problems.push("Enter a valid email address.");
  return problems;
}
