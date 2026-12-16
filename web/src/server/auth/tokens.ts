import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Opaque tokens for sessions and for invite/reset links (B2.3, B2.4, BD4).
 *
 * The browser holds the token; the database stores only its SHA-256 hash. A stolen database
 * backup therefore yields nothing that can be presented as a credential.
 *
 * SHA-256 is right here where argon2id is right for passwords: a password is short, guessable
 * and chosen by a human, so hashing it must be deliberately slow. A token is 256 bits of
 * randomness — there is nothing to guess, and the lookup happens on every request, so it must
 * be fast.
 */

/** 32 random bytes, base64url: 43 characters, safe in a cookie and in a URL. */
export function createToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Compare two hashes without leaking how far they matched.
 *
 * A normal `===` on strings exits at the first differing byte, so the time it takes reveals
 * the length of the matching prefix. Irrelevant for a hash looked up by primary key, but free
 * to do properly, and the habit matters where it isn't free.
 */
export function tokensMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** How long each kind of link lasts (handover §3). */
export const TOKEN_LIFETIME_MS = {
  /** A new colleague may not open their email today. */
  INVITE: 7 * 24 * 60 * 60 * 1000,
  /** A reset link is a live credential, so it expires quickly. */
  RESET: 60 * 60 * 1000,
} as const;

/** Sessions slide: each use extends them, up to this long since last seen (B2.3). */
export const SESSION_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;

/** Don't write to the database on every request just to move `lastSeenAt` a few seconds. */
export const SESSION_TOUCH_INTERVAL_MS = 60 * 60 * 1000;
