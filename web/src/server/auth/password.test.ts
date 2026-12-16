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
  /** Median of a few runs, since any single timing on a shared CI runner is noise. */
  async function medianMs(work: () => Promise<unknown>, runs = 5): Promise<number> {
    const samples: number[] = [];
    for (let i = 0; i < runs; i++) {
      const started = performance.now();
      await work();
      samples.push(performance.now() - started);
    }
    return samples.sort((a, b) => a - b)[Math.floor(runs / 2)]!;
  }

  it("costs about as much as a real verification, so timing cannot tell them apart", async () => {
    const hash = await hashPassword("Correct#Horse1");

    const real = await medianMs(() => verifyPassword(hash, "Wrong#Horse9"));
    const dummy = await medianMs(() => wasteTimeLikeAVerification("Wrong#Horse9"));

    // The assertion is deliberately **relative**. An earlier version of this test required
    // more than 10 ms of wall clock and passed locally (~28 ms) while failing on CI, where
    // the same hash takes 8 ms — a test that depends on how fast the machine is tells you
    // about the machine, not about the code.
    //
    // What matters is the ratio. A *malformed* dummy hash is rejected before argon2 does any
    // work and returns in roughly 0.07 ms against ~20 ms, which is exactly the leak this
    // guards against. (A correctly shaped but made-up hash costs full price, so the risk is
    // a junk constant, not an invented one.) Half the cost of a real verification sits far
    // above that cliff and far below the noise between two genuine argon2 calls.
    expect(dummy).toBeGreaterThan(real * 0.5);
  }, SLOW);
});
