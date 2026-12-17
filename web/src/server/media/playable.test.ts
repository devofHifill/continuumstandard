import { describe, expect, it, vi } from "vitest";
import type { StoredVideo } from "../repositories/content";
import { DEFAULT_PLAYBACK_SLACK_SEC } from "./mux";

/**
 * Resolving a stored video into a playable one (B5.3).
 *
 * The environment is **mocked rather than mutated**. An earlier version of this file set and
 * unset `process.env` and called `vi.resetModules()` before a dynamic import, to get around
 * `mediaEnv()`'s cache \u2014 which rebuilt the whole module graph four times, inside a five-second
 * timeout, for no gain. Stating "there is no signing key" directly is both faster and a clearer
 * description of the case under test.
 */

const env = vi.hoisted(() => ({
  key: null as { keyId: string; privateKey: string } | null,
  halfConfigured: false,
  slackSec: 7200,
}));

vi.mock("../env", () => ({
  muxSigningKey: () => {
    if (env.halfConfigured) {
      throw new Error(
        "Mux signing is half-configured: MUX_SIGNING_KEY_ID and MUX_SIGNING_PRIVATE_KEY must be set together.",
      );
    }
    return env.key;
  },
  mediaEnv: () => ({ MUX_PLAYBACK_SLACK_SEC: env.slackSec }),
}));

const { toPlayableVideo } = await import("./playable");
const { generateKeyPairSync } = await import("node:crypto");

const pem = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();

const muxVideo: StoredVideo = {
  id: "vid-1",
  moduleId: "mod-1",
  sourceUrl: null,
  muxAssetId: "asset-1",
  muxPlaybackId: "pb-1",
  durationSec: 600,
};

function claimsOf(url: string) {
  const token = new URL(url).searchParams.get("token")!;
  return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
}

describe("a video stored in Mux", () => {
  it("is signed with the configured slack, not the compiled-in default", () => {
    // This is the test that would have caught MUX_PLAYBACK_SLACK_SEC being validated,
    // documented, printed by `check:env` \u2014 and never read. It was found only because the
    // configured value happened to equal the default, so the assertion that was meant to prove
    // the wiring proved nothing. The numbers here are deliberately unequal.
    env.key = { keyId: "k", privateKey: pem };
    env.halfConfigured = false;
    env.slackSec = 1234;
    expect(env.slackSec).not.toBe(DEFAULT_PLAYBACK_SLACK_SEC);

    const claims = claimsOf(toPlayableVideo(muxVideo).sourceUrl);
    expect(claims.exp - claims.iat).toBe(600 + 1234);
  });

  it("gets a poster signed for the thumbnail audience", () => {
    env.key = { keyId: "k", privateKey: pem };
    env.slackSec = 7200;
    const played = toPlayableVideo(muxVideo);
    expect(claimsOf(played.sourceUrl).aud).toBe("v");
    expect(claimsOf(played.posterUrl!).aud).toBe("t");
  });

  it("keeps an uploaded poster rather than generating one", () => {
    env.key = { keyId: "k", privateKey: pem };
    const played = toPlayableVideo({ ...muxVideo, posterUrl: "/posters/a.jpg" });
    expect(played.posterUrl).toBe("/posters/a.jpg");
  });
});

describe("a video stored in Mux on a server with no signing key", () => {
  it("says the key is missing, rather than returning something unplayable", () => {
    env.key = null;
    env.halfConfigured = false;
    // A spinner and a silent failure would send someone hunting through the player, the network
    // tab and Mux's dashboard for a problem that is one absent environment variable.
    expect(() => toPlayableVideo(muxVideo)).toThrow(/no signing key configured/);
  });

  it("refuses to run half-configured", () => {
    env.halfConfigured = true;
    // An id with no key is a deployment someone is halfway through. Falling back to "no Mux"
    // would hide the mistake until a learner met it.
    expect(() => toPlayableVideo(muxVideo)).toThrow(/half-configured/);
    env.halfConfigured = false;
  });
});

describe("a video with a plain link", () => {
  it("is passed through untouched, with no key needed", () => {
    env.key = null;
    const played = toPlayableVideo({
      ...muxVideo,
      sourceUrl: "https://stream.test/a.m3u8",
      muxAssetId: null,
      muxPlaybackId: null,
      posterUrl: "/posters/a.jpg",
      captionsUrl: "/captions/a.vtt",
    });
    expect(played.sourceUrl).toBe("https://stream.test/a.m3u8");
    expect(played.posterUrl).toBe("/posters/a.jpg");
    expect(played.captionsUrl).toBe("/captions/a.vtt");
  });
});

describe("a video with neither", () => {
  it("fails where it is read, not silently at the player", () => {
    // The `scenario_videos_playable` constraint makes this unreachable from the database. The
    // check is here because "unreachable" describes today's schema, not tomorrow's.
    expect(() =>
      toPlayableVideo({ ...muxVideo, sourceUrl: null, muxAssetId: null, muxPlaybackId: null }),
    ).toThrow(/no playable source/);
  });
});
