import "server-only";
import { createPrivateKey, createSign, type KeyObject } from "node:crypto";

/**
 * Signing Mux playback tokens (B5.3, decision BD7).
 *
 * A Mux asset with a *signed* playback policy has no usable URL. What exists is a **playback
 * id**, and a URL is only playable while it carries a short-lived JWT that we sign with a
 * private key Mux gave us. That is the whole mechanism by which "only assigned learners may
 * watch" becomes true outside our own application.
 *
 * ## Two things here were confirmed against Mux's own SDK, not assumed
 *
 * **`kid` goes in the payload, not the JWT header.** RFC 7515 defines `kid` as a *header*
 * parameter, and `jsonwebtoken`'s `keyid` option puts it there, so writing this from habit
 * produces a token Mux rejects. Mux's SDK (`src/lib/jwt.ts` in `muxinc/mux-node-sdk`) builds:
 *
 * ```js
 * const header = { alg: options.algorithm || 'RS256', typ: 'JWT' };
 * const claims = { ...payload, ...(options.keyid ? { kid: options.keyid } : {}) };
 * ```
 *
 * The header carries `alg` and `typ` and nothing else. This is the kind of detail that
 * typechecks perfectly and fails only against Mux's servers — which we cannot reach from here —
 * so it was worth reading the source for.
 *
 * **The expiry must outlast the video.** Mux's guide: `exp` should be later than the current
 * time plus the video's duration, or parts of the video may fail to play. HLS keeps requesting
 * segments for as long as someone is watching, and each request is checked against the same
 * token.
 *
 * ## Why this is hand-rolled rather than a library
 *
 * We only ever **sign**. Mux verifies. Every notorious JWT trap — `alg: none`, algorithm
 * confusion, key confusion — lives in *verification*, and we do none of it. What is left is
 * two base64url strings and an RSA signature, so a dependency would buy very little. If this
 * file ever grows a `verify`, that reasoning stops holding and a library should replace it.
 */

/** What a token is allowed to fetch. Mux's values, from the SDK's `TypeClaim`. */
export const MUX_AUDIENCE = {
  video: "v",
  thumbnail: "t",
  gif: "g",
  storyboard: "s",
  drmLicense: "d",
} as const;

export type MuxAudience = (typeof MUX_AUDIENCE)[keyof typeof MUX_AUDIENCE];

export interface MuxSigningKey {
  /** The signing key's id. Mux shows it next to the key; it is not an API token id. */
  keyId: string;
  /** The private key: PEM, or the base64 of a PEM, as Mux hands it over. */
  privateKey: string;
}

export interface SignPlaybackOptions {
  playbackId: string;
  audience: MuxAudience;
  /** Seconds from now. The caller works this out from the video's length. */
  expiresInSec: number;
  key: MuxSigningKey;
  /** Overridable so tests are not at the mercy of the clock. */
  now?: Date;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

/**
 * Accept the private key in the two shapes Mux hands it over in.
 *
 * The dashboard offers a base64 blob; a file or a secret manager usually holds the PEM itself.
 * Both are accepted because the alternative is an operator pasting one and getting an error
 * that says nothing about which was expected.
 */
export function readPrivateKey(value: string): KeyObject {
  const trimmed = value.trim();
  const pem = trimmed.startsWith("-----BEGIN")
    ? trimmed
    : Buffer.from(trimmed, "base64").toString("utf8").trim();

  if (!pem.startsWith("-----BEGIN")) {
    throw new Error(
      "MUX_SIGNING_PRIVATE_KEY is neither a PEM private key nor the base64 of one. " +
        "Mux shows the key once, when it is created; if it was lost, create another.",
    );
  }
  // Handles PKCS#1 ("BEGIN RSA PRIVATE KEY") and PKCS#8 ("BEGIN PRIVATE KEY") alike.
  return createPrivateKey(pem);
}

/**
 * A signed playback token for one asset.
 *
 * Note what is **not** a parameter: who is watching. The token says nothing about the learner,
 * because Mux does not know about learners — the authorisation happened before we got here, and
 * this is only its expression. Anyone holding the token can watch until it expires, which is
 * why the lifetime is hours rather than days.
 */
export function signPlaybackToken(options: SignPlaybackOptions): string {
  const { playbackId, audience, expiresInSec, key } = options;
  if (!playbackId) throw new Error("A playback token needs a playback id.");
  if (!Number.isInteger(expiresInSec) || expiresInSec <= 0) {
    throw new Error(`A playback token needs a positive expiry in seconds, not ${expiresInSec}.`);
  }

  const issuedAt = Math.floor((options.now?.getTime() ?? Date.now()) / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    sub: playbackId,
    aud: audience,
    exp: issuedAt + expiresInSec,
    iat: issuedAt,
    // In the claims, not the header. See the note at the top of this file.
    kid: key.keyId,
  };

  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signature = createSign("RSA-SHA256").update(signingInput).sign(readPrivateKey(key.privateKey));
  return `${signingInput}.${base64url(signature)}`;
}

/** Where Mux serves the stream. The token is a query parameter; everything else is the id. */
export function muxStreamUrl(playbackId: string, token: string): string {
  return `https://stream.mux.com/${encodeURIComponent(playbackId)}.m3u8?token=${encodeURIComponent(token)}`;
}

/** A still from the video, for a module's poster image. */
export function muxThumbnailUrl(playbackId: string, token: string): string {
  return `https://image.mux.com/${encodeURIComponent(playbackId)}/thumbnail.jpg?token=${encodeURIComponent(token)}`;
}

/**
 * How long a token for this video should last.
 *
 * Mux's own guidance is that `exp` must be beyond now plus the video's duration, or later
 * segments fail to load. The video's length is therefore the floor, not the answer: a learner
 * pauses, takes a call, answers a decision point and comes back. The slack on top is what makes
 * the difference between "it works" and "it worked for people who did not stop".
 *
 * It stays in hours, though, because the signed URL is a bearer token: whoever holds it watches
 * until it expires. Every page load mints a fresh one, so there is nothing to gain from a long
 * life beyond one sitting.
 */
export function playbackExpirySec(durationSec: number, slackSec = DEFAULT_PLAYBACK_SLACK_SEC): number {
  const duration = Number.isFinite(durationSec) && durationSec > 0 ? Math.ceil(durationSec) : 0;
  return duration + slackSec;
}

/** Two hours of pausing, phone calls and second thoughts. */
export const DEFAULT_PLAYBACK_SLACK_SEC = 2 * 60 * 60;
