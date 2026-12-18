import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The invariant that B6.6 found broken: **every table has row-level security enabled.**
 *
 * `rate_limit_attempts` went nineteen migrations without a policy, and not by decision. RLS
 * landed in `0001`, that table in `0002`, and nothing connected them — because `0001` sets
 * `ALTER DEFAULT PRIVILEGES`, so a new table is *granted* to the app role automatically, while
 * Postgres has no equivalent for enabling RLS. New tables inherited access by default and
 * protection never.
 *
 * So this reads the migrations rather than the database. A test that needed Postgres could not
 * run in CI, and the mistake is made when the migration is *written* — which is the moment this
 * catches it, on the pull request that introduces it rather than on a deployment afterwards.
 *
 * Adding a table means adding `ENABLE ROW LEVEL SECURITY` and at least one policy in the same
 * change. If a table genuinely needs permissive policies, say so in the migration and write
 * them; what is not allowed is a table with no policies at all, because that is indistinguishable
 * from having forgotten.
 */

const dir = join(__dirname, "../../../drizzle");
const sql = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(join(dir, f), "utf8"))
  .join("\n");

function matchAll(pattern: RegExp): string[] {
  return [...sql.matchAll(pattern)].map((m) => m[1]);
}

const created = matchAll(/CREATE TABLE(?: IF NOT EXISTS)? "([a-z_]+)"/g);
const rlsEnabled = new Set(matchAll(/ALTER TABLE "([a-z_]+)" ENABLE ROW LEVEL SECURITY/g));
const withPolicy = new Set(matchAll(/CREATE POLICY "[a-z_]+" ON "([a-z_]+)"/g));

describe("the migrations", () => {
  it("create the tables this test expects to find", () => {
    // A guard on the guard: if the CREATE TABLE pattern ever stops matching, every assertion
    // below would pass vacuously over an empty list.
    expect(created.length).toBeGreaterThanOrEqual(19);
    expect(created).toContain("rate_limit_attempts");
    expect(created).toContain("users");
  });

  it.each([...new Set(created)])("enable row-level security on %s", (table) => {
    expect(rlsEnabled.has(table)).toBe(true);
  });

  it.each([...new Set(created)])("write at least one policy for %s", (table) => {
    expect(withPolicy.has(table)).toBe(true);
  });
});

describe("rate_limit_attempts specifically", () => {
  it("has no UPDATE policy, because an attempt is a fact at a point in time", () => {
    expect(sql).not.toMatch(/CREATE POLICY "[a-z_]+" ON "rate_limit_attempts" FOR UPDATE/);
  });

  it("has the app role's UPDATE grant revoked as well, so it is refused twice over", () => {
    expect(sql).toMatch(/REVOKE UPDATE ON "rate_limit_attempts" FROM continuum_app/);
  });
});
