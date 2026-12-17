import "server-only";
import { ServiceError } from "@/lib/data/service";
import type { ScenarioVideo } from "@/lib/types";
import type { StoredVideo } from "../repositories/content";
import { mediaEnv, muxSigningKey } from "../env";
import {
  MUX_AUDIENCE,
  muxStreamUrl,
  muxThumbnailUrl,
  playbackExpirySec,
  signPlaybackToken,
} from "./mux";

/**
 * Turning a stored video into one a browser can play (B5.3).
 *
 * This is the single place where "where the video is" becomes "a URL you may use, for a while".
 * It exists because `StoredVideo` holds two possible addresses and `ScenarioVideo.sourceUrl` is
 * one string: somebody has to choose, and that choice needs a private key and an expiry, which
 * is service work rather than repository work.
 *
 * **The frontend never learns that any of this happened.** `ScenarioVideo` is unchanged, so the
 * player keeps loading `sourceUrl` exactly as it did against the mock. That was worth preserving
 * deliberately: the alternative \u2014 a `muxPlaybackId` field and a player that knows about Mux \u2014
 * would have put a vendor's name in the component that plays video, and in the contract suite.
 */

export interface PlayableOptions {
  /**
   * Extra seconds beyond the video's length, for pausing. Defaults to `MUX_PLAYBACK_SLACK_SEC`.
   *
   * Only tests pass this. It exists so the number can be varied without the environment, and
   * because the *caller* is the only one who could ever know a video deserves a different
   * margin — nothing does today.
   */
  slackSec?: number;
  /** Overridable for tests. */
  now?: Date;
}

export function toPlayableVideo(video: StoredVideo, options: PlayableOptions = {}): ScenarioVideo {
  const base = {
    id: video.id,
    moduleId: video.moduleId,
    durationSec: video.durationSec,
    ...(video.captionsUrl ? { captionsUrl: video.captionsUrl } : {}),
  };

  if (video.muxPlaybackId) {
    const key = muxSigningKey();
    if (!key) {
      // A Mux asset with no key to sign for it is not a 404 and not a blank player: it is a
      // deployment that is missing a secret. Say so, loudly, rather than leaving a learner
      // looking at a spinner while the real problem sits in the environment.
      throw new ServiceError(
        "NETWORK",
        "This video is stored in Mux, but the server has no signing key configured.",
      );
    }

    // The configured margin, not the compiled-in one. Reading this from the environment is the
    // whole reason it is in the environment — the default in `mux.ts` is a fallback for a caller
    // that has no settings, not the value this server runs with.
    const expiresInSec = playbackExpirySec(
      video.durationSec,
      options.slackSec ?? mediaEnv().MUX_PLAYBACK_SLACK_SEC,
    );
    const token = signPlaybackToken({
      playbackId: video.muxPlaybackId,
      audience: MUX_AUDIENCE.video,
      expiresInSec,
      key,
      now: options.now,
    });

    return {
      ...base,
      sourceUrl: muxStreamUrl(video.muxPlaybackId, token),
      // A poster from Mux needs its own token: the thumbnail audience is a different `aud`, so
      // a video token will not fetch an image. An uploaded poster (B5.5) wins if there is one.
      posterUrl:
        video.posterUrl ??
        muxThumbnailUrl(
          video.muxPlaybackId,
          signPlaybackToken({
            playbackId: video.muxPlaybackId,
            audience: MUX_AUDIENCE.thumbnail,
            expiresInSec,
            key,
            now: options.now,
          }),
        ),
    };
  }

  if (video.sourceUrl) {
    return { ...base, sourceUrl: video.sourceUrl, ...(video.posterUrl ? { posterUrl: video.posterUrl } : {}) };
  }

  // The check constraint `scenario_videos_playable` makes this unreachable from the database.
  // It is here because "unreachable" is a statement about today's schema, and a row that
  // reaches a player with nothing to play should fail where it can be read, not silently.
  throw new ServiceError("NETWORK", "This video has no playable source.");
}

/** Whether a stored video can be played at all — what publishing actually requires. */
export function hasPlayableSource(video: Pick<StoredVideo, "sourceUrl" | "muxPlaybackId">): boolean {
  return Boolean(video.sourceUrl || video.muxPlaybackId);
}
