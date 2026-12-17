import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLAYBACK_SLACK_SEC,
  MUX_AUDIENCE,
  muxStreamUrl,
  playbackExpirySec,
  readPrivateKey,
  signPlaybackToken,
} from "./mux";

/**
 * What can and cannot be proved here (B5.3).
 *
 * **Can:** that the token is a well-formed RS256 JWT, that its signature verifies against the
 * matching public key, and that every claim is where Mux's own SDK puts it.
 *
 * **Cannot:** that Mux accepts it. That needs an account, a signing key and an uploaded asset,
 * none of which exist yet. So these tests are written against the *format* \u2014 which is the part
 * a later change could silently break \u2014 and the remaining risk is stated plainly in the plan
 * rather than papered over with a mock of Mux's edge that would only ever agree with us.
 */

// A throwaway keypair: the signing key Mux issues is an RSA private key, and nothing here needs
// Mux's own. Generated per run so no key material lives in the repository.
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const key = { keyId: "test-signing-key", privateKey: pem };

function decode(token: string) {
  const [header, claims, signature] = token.split(".");
  return {
    header: JSON.parse(Buffer.from(header, "base64url").toString("utf8")),
    claims: JSON.parse(Buffer.from(claims, "base64url").toString("utf8")),
    signature,
    signingInput: `${header}.${claims}`,
  };
}

describe("signing a Mux playback token", () => {
  const token = signPlaybackToken({
    playbackId: "pb_abc123",
    audience: MUX_AUDIENCE.video,
    expiresInSec: 3600,
    key,
    now: new Date("2026-12-17T12:00:00.000Z"),
  });

  it("is a three-part JWT whose signature verifies", () => {
    const { signingInput, signature } = decode(token);
    const verified = createVerify("RSA-SHA256").update(signingInput).verify(publicKey, Buffer.from(signature, "base64url"));
    expect(verified).toBe(true);
  });

  it("names RS256 in the header, and nothing else", () => {
    // Mux's SDK builds exactly `{ alg, typ }`. An extra header parameter is not harmless: it
    // changes the bytes that were signed, and only Mux can tell us it dislikes them.
    expect(decode(token).header).toEqual({ alg: "RS256", typ: "JWT" });
  });

  it("puts the signing key id in the CLAIMS, not the header", () => {
    // The surprising one, and the reason this test exists. RFC 7515 defines `kid` as a header
    // parameter and `jsonwebtoken`'s `keyid` option puts it there, so the obvious implementation
    // is wrong. Mux's SDK spreads it into the claims:
    //   const claims = { ...payload, ...(options.keyid ? { kid: options.keyid } : {}) };
    const { header, claims } = decode(token);
    expect(claims.kid).toBe("test-signing-key");
    expect(header).not.toHaveProperty("kid");
  });

  it("carries the playback id as the subject and the use as the audience", () => {
    const { claims } = decode(token);
    expect(claims.sub).toBe("pb_abc123");
    expect(claims.aud).toBe("v");
  });

  it("expires when asked to, counted from the given moment", () => {
    const issued = Math.floor(new Date("2026-12-17T12:00:00.000Z").getTime() / 1000);
    const { claims } = decode(token);
    expect(claims.iat).toBe(issued);
    expect(claims.exp).toBe(issued + 3600);
  });

  it("signs a thumbnail with a different audience", () => {
    // A video token does not fetch an image: the audience is part of what was signed, so the
    // poster needs its own token rather than a reused one.
    const thumb = signPlaybackToken({ playbackId: "pb_abc123", audience: MUX_AUDIENCE.thumbnail, expiresInSec: 60, key });
    expect(decode(thumb).claims.aud).toBe("t");
  });

  it("refuses an expiry that is not a positive whole number of seconds", () => {
    for (const expiresInSec of [0, -60, 1.5, Number.NaN]) {
      expect(() => signPlaybackToken({ playbackId: "pb", audience: MUX_AUDIENCE.video, expiresInSec, key })).toThrow();
    }
  });

  it("refuses to sign for no playback id", () => {
    expect(() => signPlaybackToken({ playbackId: "", audience: MUX_AUDIENCE.video, expiresInSec: 60, key })).toThrow();
  });
});

describe("reading the signing key", () => {
  it("accepts the PEM Mux shows", () => {
    expect(() => readPrivateKey(pem)).not.toThrow();
  });

  it("accepts the base64 of that PEM, which is how Mux hands it over", () => {
    expect(() => readPrivateKey(Buffer.from(pem, "utf8").toString("base64"))).not.toThrow();
  });

  it("signs identically whichever form it was given", () => {
    const args = { playbackId: "pb", audience: MUX_AUDIENCE.video, expiresInSec: 60, now: new Date("2026-12-17T12:00:00.000Z") } as const;
    const fromPem = signPlaybackToken({ ...args, key: { keyId: "k", privateKey: pem } });
    const fromBase64 = signPlaybackToken({ ...args, key: { keyId: "k", privateKey: Buffer.from(pem).toString("base64") } });
    expect(fromBase64).toBe(fromPem);
  });

  it("says what is wrong when the key is neither", () => {
    expect(() => readPrivateKey("not-a-key")).toThrow(/neither a PEM private key nor the base64 of one/);
  });
});

describe("how long a token should last", () => {
  it("always outlives the video itself", () => {
    // Mux's own guidance: exp must be beyond now plus the duration, or later segments fail.
    // This is the rule that keeps a learner from being cut off at minute nine of a ten-minute
    // scenario, which would look like a broken video rather than an expired token.
    for (const duration of [1, 60, 635, 3600]) {
      expect(playbackExpirySec(duration)).toBeGreaterThan(duration);
    }
  });

  it("adds room for pausing on top of the length", () => {
    expect(playbackExpirySec(600)).toBe(600 + DEFAULT_PLAYBACK_SLACK_SEC);
    expect(playbackExpirySec(600, 60)).toBe(660);
  });

  it("still returns a usable expiry for a nonsense duration", () => {
    for (const duration of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(playbackExpirySec(duration)).toBe(DEFAULT_PLAYBACK_SLACK_SEC);
    }
  });

  it("rounds a fractional duration up, never down", () => {
    expect(playbackExpirySec(10.2, 0)).toBe(11);
  });
});

describe("the playback URL", () => {
  it("puts the token in the query string, where Mux looks for it", () => {
    const url = new URL(muxStreamUrl("pb_abc123", "signed.token.value"));
    expect(url.origin + url.pathname).toBe("https://stream.mux.com/pb_abc123.m3u8");
    expect(url.searchParams.get("token")).toBe("signed.token.value");
  });
});
