import "server-only";
import { randomBytes } from "node:crypto";

/**
 * Record ids (B1.1).
 *
 * Primary keys are **text**, not uuid, for one deliberate reason: the Postgres seed inserts
 * the same ids the mock backend uses (`fac-harbor`, `usr-h-l1`, `mod-intake`), so the 74
 * tests written against the mock become the contract suite for the real API without being
 * rewritten (BD12). It also makes a `psql` session and a log line readable.
 *
 * Ids created at runtime are a short prefix plus 128 bits of randomness, so they are
 * unguessable and collision-free in practice — the same shape Stripe and GitHub use.
 */

export const ID_PREFIXES = {
  facility: "fac",
  user: "usr",
  session: "ses",
  authToken: "tok",
  module: "mod",
  video: "vid",
  checkpoint: "cp",
  checkpointOption: "cpo",
  checkpointResponse: "cpr",
  assessment: "asm",
  question: "qst",
  answerOption: "ans",
  attempt: "att",
  assignment: "asg",
  lead: "led",
  activity: "act",
  rateLimit: "rl",
} as const;

export type IdPrefix = (typeof ID_PREFIXES)[keyof typeof ID_PREFIXES];

/** `usr_8Kj2mQ...` — 16 random bytes, base64url, so no separator or case ambiguity. */
export function newId(prefix: IdPrefix): string {
  return `${prefix}_${randomBytes(16).toString("base64url")}`;
}
