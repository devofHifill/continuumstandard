import "server-only";

/**
 * Reading Postgres's own error codes off a Drizzle error (B3, generalised in B4).
 *
 * Drizzle wraps the driver's error in a `DrizzleQueryError`, so `e.code` is undefined and
 * Postgres's actual code — `23505` for a unique violation, `23503` for a foreign key — sits
 * on `e.cause`. B3 lost a bug to exactly this: a duplicate-email check that never matched,
 * turning a clear message into a 500. The chain is walked, not indexed, because wrapping is
 * the library's business and may gain a layer; the depth limit is there so a cyclic `cause`
 * cannot spin.
 *
 * These are the two codes the application turns into sentences. Everything else is a fault,
 * and faults should surface as faults.
 */
function matches(e: unknown, code: string, constraint?: string): boolean {
  let current: unknown = e;
  for (let depth = 0; current != null && depth < 5; depth += 1) {
    const err = current as { code?: string; constraint?: string; cause?: unknown };
    if (err.code === code && (!constraint || err.constraint === constraint)) return true;
    current = err.cause;
  }
  return false;
}

/** 23505 — a unique index refused the row. */
export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  return matches(e, "23505", constraint);
}

/**
 * 23503 — a foreign key refused it. For content this is the deliberate one: the learning
 * tables point at checkpoints, options and questions with ON DELETE RESTRICT, so "content a
 * learner has answered cannot be deleted" is a database rule and this is how it arrives.
 */
export function isForeignKeyViolation(e: unknown, constraint?: string): boolean {
  return matches(e, "23503", constraint);
}
