import "server-only";
import { z } from "zod";
import { activityTypeEnum } from "../db/schema/enums";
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

// ── Training content (B4.1–B4.3) ──────────────────────────
//
// These schemas check *shape*, not rules: that a timestamp is a number, that an id is a
// non-empty string. Whether the decision points are far enough apart, or the pass mark sane,
// is `src/lib/content.ts`'s job — the same functions the editor uses, so the messages match
// what the author already saw. Validating twice in two vocabularies is how the two drift.
//
// B4 found out what that costs. These schemas first carried `passPercent: min(1).max(100)`,
// which is a *rule*, and the rule was already written in `assessmentProblems`. Zod got there
// first and answered "Too small: expected number to be >=1" — true, unreadable, and not the
// sentence the author was shown while typing. So the numeric bounds here are deliberately
// generous: they stop an absurd payload, and the content rules own every message an author
// reads. Where a limit below looks loose, that is why.

/** The editor sends `new-…` for items just added; the server mints the real id. */
const draftId = z.string().trim().min(1).max(64);

export const moduleDetailsSchema = z.object({
  // `moduleDetailProblems` states the real limits (a title under 120 characters, 1–600
  // minutes) in the words the editor shows. These ceilings exist only so a megabyte of text
  // never reaches the database.
  title: z.string().trim().max(4000),
  description: z.string().trim().max(20_000),
  category: z.string().trim().max(2000),
  learningObjectives: z.array(z.string().trim().max(2000)).max(50).default([]),
  // Defaulted rather than required: a new module has no thumbnail until someone picks one,
  // and the service substitutes the placeholder.
  thumbnailUrl: z.string().trim().max(2000).default(""),
  estimatedMinutes: z.coerce.number().finite(),
});

/**
 * A module's video (B4.1, extended in B5.3).
 *
 * `sourceUrl` stopped being required when Mux arrived: an asset held by Mux has no URL, only a
 * playback id the server signs for. The "one or the other" rule is checked here *and* by the
 * `scenario_videos_playable` check constraint — the schema for the message, the constraint for
 * the guarantee, as elsewhere.
 *
 * The wording stays the author's: somebody who submits neither is told to add the video, not
 * that a field is missing.
 */
export const videoSchema = z
  .object({
    sourceUrl: optionalText(2000),
    muxPlaybackId: optionalText(200),
    muxAssetId: optionalText(200),
    // The browser reports duration as a float; the column is an integer.
    durationSec: z.coerce.number().min(0, "Load the video preview so its length is known.").max(86_400),
    posterUrl: optionalText(2000),
    captionsUrl: optionalText(2000),
  })
  .refine((v) => Boolean(v.sourceUrl || v.muxPlaybackId), {
    message: "Add the scenario video.",
    path: ["sourceUrl"],
  });

const checkpointOptionSchema = z.object({
  id: draftId,
  label: z.string().trim().max(300),
  rationale: optionalText(2000),
});

export const checkpointsSchema = z.object({
  checkpoints: z
    .array(
      z.object({
        id: draftId,
        timestampSec: z.coerce.number().min(0).max(86_400),
        prompt: z.string().trim().max(1000),
        generalRationale: optionalText(2000),
        // Bounds here are a denial-of-service guard, not the authoring rule: `MIN_OPTIONS`
        // and `MAX_OPTIONS` in lib/content.ts give the author the real message.
        options: z.array(checkpointOptionSchema).max(20),
      }),
    )
    .max(50),
});

const answerOptionSchema = z.object({
  id: draftId,
  label: z.string().trim().max(300),
  isCorrect: z.boolean().default(false),
});

export const assessmentSchema = z.object({
  // Bounds and whole-numberness are `assessmentProblems`' to state: "Pass mark must be a whole
  // number from 1 to 100." and "Attempts must be at least 1 (or unlimited)."
  passPercent: z.coerce.number().finite(),
  // `null` means unlimited retries (D6) and must survive JSON as itself, so it is nullable
  // rather than optional — an absent key and an explicit null mean different things here.
  maxAttempts: z.coerce.number().finite().nullable().default(null),
  questions: z
    .array(
      z.object({
        id: draftId,
        text: z.string().trim().max(1000),
        feedback: optionalText(2000),
        options: z.array(answerOptionSchema).max(20),
      }),
    )
    .max(100),
});

export const moduleStatusSchema = z.object({
  status: z.enum(["DRAFT", "ACTIVE", "DISABLED"], {
    message: "Choose draft, published or disabled.",
  }),
});

export const assignSchema = z.object({
  userIds: z.array(z.string().trim().min(1)).min(1, "Choose at least one learner.").max(500),
  moduleIds: z.array(z.string().trim().min(1)).min(1, "Choose at least one module.").max(100),
});

// ── The scenario player (B4.4) ────────────────────────────

/** Which option the learner chose. Whether it belongs to the decision point is the service's. */
export const checkpointAnswerSchema = z.object({
  optionId: z.string().trim().min(1, "Choose an answer."),
});

/**
 * Where the learner is in the video (B4.5).
 *
 * Deliberately permissive: a position past the end, or a `furthestSec` behind what the server
 * already knows, is not a malformed request — it is a claim the service will quietly correct.
 * Rejecting it would turn an ordinary rounding difference into an error on an endpoint the
 * player calls every few seconds.
 */
export const progressUpdateSchema = z.object({
  positionSec: z.coerce.number().finite(),
  furthestSec: z.coerce.number().finite(),
  videoCompleted: z.boolean().optional(),
});

/**
 * A knowledge-check attempt (B4.6): questionId → chosen optionId, and nothing else.
 *
 * Notably absent: the score and whether it passed. Those are computed on the server, so there
 * is no field here for a client to assert them in.
 */
export const attemptSchema = z.object({
  answers: z.record(z.string().trim().min(1), z.string().trim().min(1)),
});

/**
 * The activity feed's query string (B4.8).
 *
 * `type` is checked against the known events rather than passed through: an unknown value
 * should be a 422 saying so, not a filter that quietly matches nothing and looks like a feed
 * with no activity in it.
 */
export const activityFilterSchema = z.object({
  facilityId: z.string().trim().min(1).optional(),
  // Taken from the database's own enum, not retyped: the first version of this schema listed
  // the types from memory and invented three that do not exist. One list, in one place, and a
  // filter value is then guaranteed to be a legal column value too.
  type: z.enum(activityTypeEnum.enumValues, { message: "That isn't an activity type." }).optional(),
  limit: z.coerce.number().int().positive().max(200).optional(),
});

/**
 * The public demo-request form (B6.3).
 *
 * Shape only. The *rules* — what counts as a name, which fields are required, how long each may
 * be — live in `lib/leads.ts` and are applied by the service, so an author reads one sentence
 * whether it came from the form, the mock or the API. B4.1 learned this the hard way: Zod
 * carrying `min(1)` on a pass mark produced "Too small: expected number to be >=1" in place of
 * the sentence somebody had written for exactly that case.
 *
 * The caps here are therefore deliberately *looser* than the real ones — they exist to stop a
 * megabyte of JSON being parsed, not to tell anyone what is wrong.
 *
 * `website` is the honeypot: a field no person sees and no person fills in. Named innocuously
 * on purpose, since a bot that reads field names should find it tempting.
 */
export const demoRequestSchema = z.object({
  name: z.string().max(4000).optional(),
  organization: z.string().max(4000).optional(),
  email: z.string().max(4000).optional(),
  phone: z.string().max(4000).optional(),
  facilities: z.string().max(4000).optional(),
  message: z.string().max(20_000).optional(),
  source: z.string().max(4000).optional(),
  /** Cloudflare Turnstile's token, as the widget names it. */
  "cf-turnstile-response": z.string().max(4000).optional(),
  /** The honeypot. Anything here means a bot filled it in. */
  website: z.string().max(4000).optional(),
});
