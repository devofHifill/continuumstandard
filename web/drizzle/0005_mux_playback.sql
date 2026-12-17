-- B5.3 — a video becomes playable by one of two routes.
--
-- Until now every video carried a `source_url`, because the seed's scenarios are plain HLS
-- files. BD7 puts the client's real videos in Mux, which does not give out a URL: it gives a
-- playback id that the server signs, per watcher, with an expiry.
--
-- Rather than overload `source_url` with a Mux URL that would be wrong the moment it was
-- stored (an unsigned Mux URL plays nothing), the two routes are kept apart:
--
--   source_url       a file we were given, played as-is
--   mux_playback_id  an asset we sign a short-lived token for at read time
--
-- `source_url` therefore has to lose NOT NULL — and that alone would allow a row with neither,
-- which the editor would save happily and a learner would meet as a blank player. The check
-- constraint is what makes "playable by some route" a property of the table instead of a rule
-- somebody has to remember.

ALTER TABLE "scenario_videos" ALTER COLUMN "source_url" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "scenario_videos" ADD COLUMN "mux_asset_id" text;--> statement-breakpoint
ALTER TABLE "scenario_videos" ADD COLUMN "mux_playback_id" text;--> statement-breakpoint
ALTER TABLE "scenario_videos" ADD CONSTRAINT "scenario_videos_playable" CHECK ("scenario_videos"."source_url" IS NOT NULL OR "scenario_videos"."mux_playback_id" IS NOT NULL);