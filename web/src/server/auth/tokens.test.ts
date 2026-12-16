import { describe, expect, it } from "vitest";
import {
  createToken,
  hashToken,
  SESSION_LIFETIME_MS,
  SESSION_TOUCH_INTERVAL_MS,
  TOKEN_LIFETIME_MS,
  tokensMatch,
} from "./tokens";

describe("createToken", () => {
  it("is 43 url-safe characters — 256 bits of randomness", () => {
    expect(createToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("never repeats", () => {
    const seen = new Set(Array.from({ length: 500 }, () => createToken()));
    expect(seen.size).toBe(500);
  });
});

describe("hashToken", () => {
  it("is a stable sha256 hex digest", () => {
    const token = createToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("does not reveal the token", () => {
    const token = createToken();
    expect(hashToken(token)).not.toContain(token);
  });

  it("differs for tokens that differ by one character", () => {
    expect(hashToken("aaaa")).not.toBe(hashToken("aaab"));
  });
});

describe("tokensMatch", () => {
  it("accepts identical values", () => {
    expect(tokensMatch("abc123", "abc123")).toBe(true);
  });

  it("rejects different values of the same length", () => {
    expect(tokensMatch("abc123", "abc124")).toBe(false);
  });

  it("rejects different lengths without throwing", () => {
    // timingSafeEqual throws on a length mismatch, so this is the guard that matters.
    expect(() => tokensMatch("short", "much-longer-value")).not.toThrow();
    expect(tokensMatch("short", "much-longer-value")).toBe(false);
  });

  it("rejects an empty value", () => {
    expect(tokensMatch("", "abc")).toBe(false);
  });
});

describe("lifetimes", () => {
  it("expires a reset link far sooner than an invite", () => {
    expect(TOKEN_LIFETIME_MS.RESET).toBeLessThan(TOKEN_LIFETIME_MS.INVITE);
    expect(TOKEN_LIFETIME_MS.RESET).toBe(60 * 60 * 1000);
    expect(TOKEN_LIFETIME_MS.INVITE).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("touches a session far less often than it lasts", () => {
    expect(SESSION_TOUCH_INTERVAL_MS).toBeLessThan(SESSION_LIFETIME_MS);
  });
});
