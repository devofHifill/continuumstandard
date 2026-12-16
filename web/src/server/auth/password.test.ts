import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword, wasteTimeLikeAVerification } from "./password";

/** Hashing is deliberately slow (~40 ms), so these tests are given room. */
const SLOW = 20_000;

describe("hashPassword", () => {
  it("produces an argon2id hash with the agreed parameters", async () => {
    const hash = await hashPassword("Correct#Horse1");
    expect(hash.startsWith("$argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
  }, SLOW);

  it("salts, so the same password hashes differently every time", async () => {
    const [a, b] = await Promise.all([hashPassword("Correct#Horse1"), hashPassword("Correct#Horse1")]);
    expect(a).not.toBe(b);
  }, SLOW);

  it("never contains the password", async () => {
    expect(await hashPassword("Correct#Horse1")).not.toContain("Correct#Horse1");
  }, SLOW);

  it("refuses a password the shared rules reject", async () => {
    // The same `validatePassword` the sign-up form uses, so the server cannot be talked into
    // storing something the UI would have refused.
    await expect(hashPassword("short")).rejects.toThrow();
  });
});

describe("verifyPassword", () => {
  it("accepts the right password and rejects a wrong one", async () => {
    const hash = await hashPassword("Correct#Horse1");
    expect(await verifyPassword(hash, "Correct#Horse1")).toBe(true);
    expect(await verifyPassword(hash, "Correct#Horse2")).toBe(false);
  }, SLOW);

  it("rejects an account that has no password yet", async () => {
    // An INVITED account: `password_hash` is null until they follow their invite link.
    expect(await verifyPassword(null, "anything")).toBe(false);
  });

  it("rejects an unreadable hash instead of throwing", async () => {
    expect(await verifyPassword("not-a-hash", "anything")).toBe(false);
  });

  it("is case-sensitive", async () => {
    const hash = await hashPassword("Correct#Horse1");
    expect(await verifyPassword(hash, "correct#horse1")).toBe(false);
  }, SLOW);
});

describe("wasteTimeLikeAVerification", () => {
  it("actually costs time, so an unknown email cannot be told apart by timing", async () => {
    const started = performance.now();
    await wasteTimeLikeAVerification("anything");
    const elapsed = performance.now() - started;

    // A fabricated dummy hash is rejected during parsing and returns almost at once, which
    // would reopen the gap this exists to close. 10 ms is well under a real hash (~40 ms)
    // but far above a parse failure.
    expect(elapsed).toBeGreaterThan(10);
  }, SLOW);
});
