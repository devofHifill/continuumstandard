import "server-only";
import { z } from "zod";
import { ServiceError } from "@/lib/data/service";

/**
 * Input schemas for the auth endpoints (BD11).
 *
 * Zod at the boundary, so a handler never sees an unvalidated value. Limits are deliberate:
 * an email field with no maximum length is a free way to make the server hash megabytes.
 */

export const emailSchema = z.string().trim().min(3).max(254).toLowerCase();

/**
 * Only a length bound on the password — no shape rules here. `validatePassword` in
 * `src/lib/auth/password.ts` is the single source of those, shared with the forms, and the
 * service applies it so the message matches what the form would have said.
 */
export const passwordSchema = z.string().min(1).max(200);

export const loginSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export const passwordResetRequestSchema = z.object({ email: emailSchema });

export const completeTokenSchema = z.object({
  purpose: z.enum(["INVITE", "RESET"]),
  password: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: passwordSchema,
  newPassword: passwordSchema,
});

/**
 * Turn a Zod failure into the one message the form should show.
 *
 * It must throw a **`ServiceError`**, not a plain `Error`. This threw a plain one from B2 until
 * B3's first malformed request exposed it: `errorResponse` recognises only `ServiceError`, so
 * every validation failure on every endpoint was answered **500 NETWORK** instead of 422
 * VALIDATION. The screens show that as "Can't reach the server — try again", with a Try again
 * button that could never work, instead of putting the message next to the field. Nothing
 * caught it earlier because B2's tests all send well-formed bodies and check the *rules*, not
 * the shape.
 *
 * The message is passed through alone, without the field name. `message` is printed to the
 * user as it arrives (handover §2), and "contactEmail: Enter a valid contact email." is not a
 * sentence anyone should read — the schemas above carry wording written for a person, which
 * is why they are worth the extra lines.
 */
export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const first = parsed.error.issues[0];
  throw new ServiceError("VALIDATION", first?.message ?? "Please check the details and try again.");
}

/**
 * Accounts and facilities (B3.3–B3.6).
 *
 * The messages are the ones the mock already shows, because the frontend prints a VALIDATION
 * message next to the field as it arrives (handover §2) — a different wording for the same
 * mistake would be a visible regression when B7 switches the screens over.
 *
 * Zod does the shape; the *rules that need the database* (an email already in use, a facility
 * name already taken) belong to the services, which can ask.
 */

/** Trim first, then measure: "   " is an empty name, not a three-character one. */
const trimmed = (max: number, required: string, tooLong: string) =>
  z
    .string()
    .trim()
    .min(1, required)
    .max(max, tooLong);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    // An empty string from a cleared form field means "no value", not "the empty value".
    .transform((v) => (v ? v : undefined));

export const personNameSchema = trimmed(
  80,
  "Enter the person's name.",
  "Keep the name under 80 characters.",
);

export const facilityInputSchema = z.object({
  name: trimmed(120, "Enter the facility name.", "Keep the name under 120 characters."),
  contactName: trimmed(80, "Enter a contact name.", "Keep the contact name under 80 characters."),
  contactEmail: z.string().trim().toLowerCase().email("Enter a valid contact email."),
  phone: optionalText(40),
});

export const learnerInputSchema = z.object({
  name: trimmed(80, "Enter the learner's name.", "Keep the name under 80 characters."),
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
  jobTitle: optionalText(80),
});

export const adminInputSchema = learnerInputSchema.extend({
  name: trimmed(80, "Enter the administrator's name.", "Keep the name under 80 characters."),
  facilityId: z.string().trim().min(1, "Choose a facility."),
});

/** Editing an admin cannot move them between facilities — a different operation entirely. */
export const adminUpdateSchema = adminInputSchema.omit({ facilityId: true });

export const profileSchema = z.object({
  name: trimmed(80, "Enter your name.", "Keep your name under 80 characters."),
  jobTitle: optionalText(80),
});
