import "server-only";
import { hash, verify } from "@node-rs/argon2";
import { validatePassword } from "@/lib/auth/password";

/**
 * Password hashing (B2.1, BD4).
 *
 * argon2id, with the parameters OWASP recommends for a server of this size: 19 MiB of
 * memory, 2 iterations, 1 lane. Memory cost is the point — it is what makes a GPU farm
 * expensive, where a fast hash like SHA-256 would be trivial to attack offline.
 *
 * The rules themselves (8+ characters, a letter and a number) live in
 * `src/lib/auth/password.ts`, shared with the forms, so the browser's instant feedback and
 * the server's real check can never disagree.
 */

/** OWASP Password Storage Cheat Sheet, argon2id: m=19456 KiB, t=2, p=1. */
const OPTIONS = {
  algorithm: 2, // Algorithm.Argon2id
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export async function hashPassword(password: string): Promise<string> {
  const problem = validatePassword(password);
  if (problem) throw new Error(`Refusing to hash a password that fails the rules: ${problem}`);
  return hash(password, OPTIONS);
}

/**
 * Check a password against a stored hash.
 *
 * Returns false rather than throwing when the hash is missing or unreadable: an INVITED user
 * has no hash yet, and that is an ordinary failed sign-in, not an error to surface.
 */
export async function verifyPassword(storedHash: string | null, password: string): Promise<boolean> {
  if (!storedHash) return false;
  try {
    return await verify(storedHash, password);
  } catch {
    return false;
  }
}

/**
 * Spend roughly the same time as a real verification when the email is unknown.
 *
 * Without this, "no such user" returns in about a millisecond while a real check takes ~40 ms,
 * and that difference tells an attacker which emails have accounts — the same leak the
 * identical error message exists to prevent (B2.2).
 *
 * It must be a **well-formed** argon2id hash with these exact parameters. Measured, with a
 * warm-up (median of 9):
 *
 *   a real hash                        19.7 ms
 *   a made-up but correctly shaped one 19.7 ms
 *   a junk string ("not-a-hash")        0.0 ms
 *
 * So what matters is the *shape*, not the provenance: argon2 parses the parameters and salt,
 * does the work, and only then compares. A malformed string is rejected before any work
 * happens and returns instantly — which would reopen the very gap this closes. Using a hash
 * of a throwaway password is simply the easiest way to be sure the shape is right. It is not
 * a secret.
 *
 * `password.test.ts` pins this down: replace the constant with a junk string and the test
 * fails.
 */
const DUMMY_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$q8NQbiIxBWsTNmH/VYXkUw$SoQLTtKxG7LIy8OyQ5JY00EmxpXRoObt2DbTHVqYyAo";

export async function wasteTimeLikeAVerification(password: string): Promise<void> {
  try {
    await verify(DUMMY_HASH, password);
  } catch {
    // Never matches — the cost has already been paid, which is the whole point.
  }
}
