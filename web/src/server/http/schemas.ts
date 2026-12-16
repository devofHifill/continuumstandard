import "server-only";
import { z } from "zod";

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

/** Turn a Zod failure into the one message the form should show. */
export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const first = parsed.error.issues[0];
  const field = first?.path.join(".");
  throw new Error(field ? `${field}: ${first?.message}` : (first?.message ?? "Invalid input."));
}
